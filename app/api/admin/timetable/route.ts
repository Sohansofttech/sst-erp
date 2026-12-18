import { NextRequest, NextResponse } from "next/server";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { resolveAuthorizedDivisionFilter } from "@/lib/security/division-context";
import { createTimetableSlot, recordAuditLog } from "@/lib/services/institution-admin.service";
import type { DayOfWeek, Prisma } from "@prisma/client";
import db from "@/lib/db";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { isInternalDatabaseError } from "@/lib/api/response";
import { ForbiddenError } from "@/lib/auth/session";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";
import { parseTimeToMinutes, timeRangesOverlap } from "@/lib/academics/timetable-conflicts";
import { loadInstitutionCalendarExclusions } from "@/lib/services/attendance-calendar-context";

const toMinutes = (time: unknown) => (typeof time === "string" ? parseTimeToMinutes(time) : null);

const isValidScheduleTimeRange = (startTime: unknown, endTime: unknown) => {
  const start = toMinutes(startTime);
  const end = toMinutes(endTime);
  return start !== null && end !== null && start < end;
};

const isUuid = (value?: string | null) =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

const academicScopeFilters = (academicYearId?: string, academicTermId?: string) => [
  ...(isUuid(academicYearId) ? [{ OR: [{ academicYearId }, { academicYearId: null }] }] : []),
  ...(isUuid(academicTermId) ? [{ OR: [{ academicTermId }, { academicTermId: null }] }] : []),
];

const VALID_DAYS = new Set(["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]);

function databaseUnavailableResponse() {
  return NextResponse.json(
    {
      success: false,
      error: "Timetable data is temporarily unavailable due to a database configuration issue. Please contact your system administrator.",
      code: "TIMETABLE_DATABASE_UNAVAILABLE",
    },
    { status: 503 }
  );
}

type DuplicateDayRequest = {
  sourceDay?: string;
  targetDay?: string;
  classId?: string;
  sectionId?: string;
  academicYearId?: string;
  academicTermId?: string;
};

async function duplicateTimetableDay(
  institutionId: string,
  divisionId: string | null | undefined,
  body: DuplicateDayRequest
) {
  const sourceDayValue = body.sourceDay?.toUpperCase() || "";
  const targetDayValue = body.targetDay?.toUpperCase() || "";
  if (
    !VALID_DAYS.has(sourceDayValue) ||
    !VALID_DAYS.has(targetDayValue) ||
    sourceDayValue === targetDayValue
  ) {
    return NextResponse.json({ success: false, error: "Select two different valid weekdays." }, { status: 400 });
  }
  const sourceDay = sourceDayValue as DayOfWeek;
  const targetDay = targetDayValue as DayOfWeek;
  if (!isUuid(body.classId) || !isUuid(body.sectionId)) {
    return NextResponse.json({ success: false, error: "A valid class and section are required." }, { status: 400 });
  }

  const classRecord = await db.class.findFirst({
    where: {
      id: body.classId,
      institutionId,
      ...(divisionId ? { divisionId } : {}),
    },
    select: { id: true, courseId: true },
  });
  if (!classRecord) {
    return NextResponse.json({ success: false, error: "Class not found in this division." }, { status: 404 });
  }

  const sectionRecord = await db.section.findFirst({
    where: { id: body.sectionId, institutionId, classId: classRecord.id },
    select: { id: true, name: true },
  });
  if (!sectionRecord) {
    return NextResponse.json({ success: false, error: "Section not found for this class." }, { status: 404 });
  }

  const scope = academicScopeFilters(body.academicYearId, body.academicTermId);
  const slotScope = {
    institutionId,
    ...(classRecord.courseId ? { courseId: classRecord.courseId } : {}),
    sectionId: sectionRecord.id,
    AND: [
      ...scope,
      ...(divisionId
        ? [{ OR: [{ course: { divisionId } }, { subject: { course: { divisionId } } }] }]
        : []),
    ],
  };
  const conflictScope = { institutionId, AND: scope };
  const [sourceSlots, targetSlots] = await Promise.all([
    db.timetableSlot.findMany({
      where: { ...slotScope, dayOfWeek: sourceDay },
      orderBy: { startTime: "asc" },
    }),
    db.timetableSlot.findMany({
      where: { ...conflictScope, dayOfWeek: targetDay },
      orderBy: { startTime: "asc" },
    }),
  ]);

  const planned: Prisma.TimetableSlotCreateManyInput[] = [];
  let conflictCount = 0;
  const reserved = [...targetSlots];
  for (const slot of sourceSlots) {
    if (!isValidScheduleTimeRange(slot.startTime, slot.endTime)) {
      conflictCount++;
      continue;
    }

    const start = toMinutes(slot.startTime);
    const end = toMinutes(slot.endTime);
    if (start === null || end === null) {
      conflictCount++;
      continue;
    }
    const conflict = reserved.some((existing) => {
      const overlaps = timeRangesOverlap(slot.startTime, slot.endTime, existing.startTime, existing.endTime);
      return (
        overlaps &&
        (existing.sectionId === slot.sectionId ||
          (!!slot.teacherId && existing.teacherId === slot.teacherId) ||
          (slot.roomNumber !== "Main Hall" && !!slot.roomNumber && existing.roomNumber === slot.roomNumber))
      );
    });
    if (conflict) {
      conflictCount++;
      continue;
    }

    const copy = {
      institutionId,
      academicYearId: slot.academicYearId,
      academicTermId: slot.academicTermId,
      courseId: slot.courseId,
      semester: slot.semester,
      section: slot.section,
      sectionId: slot.sectionId,
      subjectId: slot.subjectId,
      staffId: slot.staffId,
      teacherId: slot.teacherId,
      periodConfigId: slot.periodConfigId,
      startTime: slot.startTime,
      endTime: slot.endTime,
      dayOfWeek: targetDay,
      roomNumber: slot.roomNumber,
      status: slot.status,
      remarks: slot.remarks,
    };
    planned.push(copy);
    reserved.push({ ...slot, dayOfWeek: targetDay });
  }

  if (planned.length) {
    await db.timetableSlot.createMany({ data: planned });
  }

  return NextResponse.json({
    success: true,
    data: { copiedCount: planned.length, conflictCount },
  });
}

export async function GET(req: NextRequest) {
  try {
    const { context: { institutionId, institutionType }, divisionId } = await resolveAuthorizedDivisionFilter(req, {
      requiredPermission: PERMISSIONS.ACADEMICS_READ,
    });
    await requireReadReq(req, institutionId);
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);
    const sectionId = req.nextUrl.searchParams.get("sectionId") || undefined;
    const dayOfWeek = req.nextUrl.searchParams.get("dayOfWeek") || undefined;
    const courseId = req.nextUrl.searchParams.get("courseId") || undefined;
    const classId = req.nextUrl.searchParams.get("classId") || undefined;
    const academicYearId = req.nextUrl.searchParams.get("academicYearId") || undefined;
    const academicTermId = req.nextUrl.searchParams.get("academicTermId") || undefined;
    const teacherId = req.nextUrl.searchParams.get("teacherId") || undefined;
    if (teacherId && !isUuid(teacherId)) {
      return NextResponse.json({ success: false, error: "A valid teacher is required." }, { status: 400 });
    }
    if (teacherId) {
      const teacher = await db.teacher.findFirst({
        where: { id: teacherId, institutionId },
        select: { id: true },
      });
      if (!teacher) {
        return NextResponse.json({ success: false, error: "Teacher not found in this institution." }, { status: 404 });
      }
    }
    const rawPage = Number.parseInt(req.nextUrl.searchParams.get("page") || "1", 10);
    const rawLimit = Number.parseInt(req.nextUrl.searchParams.get("limit") || "500", 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 1000) : 500;
    const skip = (page - 1) * limit;

    const where: any = {
      institutionId,
      ...(courseId ? { courseId } : {}),
      ...(teacherId ? { teacherId } : {}),
    };
    const scopedFilters: any[] = [];
    if (classId && isUuid(classId)) {
      scopedFilters.push({
        OR: [
          { sectionRel: { classId } },
          ...(courseId ? [{ sectionId: null }] : []),
        ],
      });
    }
    if (divisionId) {
      scopedFilters.push({
        OR: [
          { course: { divisionId } },
          { subject: { course: { divisionId } } },
          { sectionRel: { is: { class: { is: { divisionId } } } } },
        ],
      });
    }
    if (academicYearId && isUuid(academicYearId)) {
      scopedFilters.push({ OR: [{ academicYearId }, { academicYearId: null }] });
    }
    if (academicTermId && isUuid(academicTermId)) {
      scopedFilters.push({ OR: [{ academicTermId }, { academicTermId: null }] });
    }
    if (sectionId) {
      if (isUuid(sectionId)) {
        const section = await db.section.findFirst({
          where: { id: sectionId, institutionId },
          select: { name: true, classId: true },
        });
        if (section) {
          scopedFilters.push({
            OR: [
              { sectionId },
              { sectionId: null, section: section.name },
            ],
          });
        } else {
          where.sectionId = sectionId;
        }
      } else {
        where.section = sectionId;
      }
    }
    if (scopedFilters.length) where.AND = scopedFilters;

    if (dayOfWeek) {
      where.dayOfWeek = dayOfWeek.toUpperCase() as any;
    }

    const [slots, total, calendarConfig] = await Promise.all([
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
            include: {
              class: {
                include: { course: true },
              },
            },
          },
        },
        orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
        skip,
        take: limit,
      }),
      db.timetableSlot.count({ where }),
      isSchool
        ? loadInstitutionCalendarExclusions(institutionId, academicYearId, divisionId)
        : Promise.resolve(null),
    ]);

    return NextResponse.json({
      success: true,
      institutionId,
      data: slots,
      ...(calendarConfig ? { calendarConfig } : {}),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        hasMore: skip + slots.length < total,
      },
    });
  } catch (error) {
    if (isInternalDatabaseError(error)) {
      return databaseUnavailableResponse();
    }
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId, permissions, userRole, institutionType } = await requireActiveSubscription(req);
    await requireWriteReq(req, institutionId);
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);
    if (isSchool && !hasPermission(permissions, PERMISSIONS.ACADEMICS_WRITE, userRole)) {
      throw new ForbiddenError("Forbidden: Missing academics:write permission.");
    }
    const body = await req.json();

    if (body.action === "duplicate-day") {
      const { divisionId } = await resolveAuthorizedDivisionFilter(
        req,
        isSchool ? { requiredPermission: PERMISSIONS.ACADEMICS_WRITE } : {}
      );
      return duplicateTimetableDay(institutionId, divisionId, body);
    }

    const replaceSlotId =
      typeof body.replaceSlotId === "string" && body.replaceSlotId.trim()
        ? body.replaceSlotId.trim()
        : null;

    if (!body.subjectId || !body.dayOfWeek || !body.startTime || !body.endTime) {
      return NextResponse.json(
        { success: false, error: "Subject, day, start and end time are required." },
        { status: 400 }
      );
    }

    const normDay = body.dayOfWeek.toUpperCase().trim();
    if (!VALID_DAYS.has(normDay) || !isValidScheduleTimeRange(body.startTime, body.endTime)) {
      return NextResponse.json(
        { success: false, error: "Select a valid day and a valid time range." },
        { status: 400 }
      );
    }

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

    // 2. Resolve and validate teacher ownership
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

      // 3. Check for conflict: teacher already booked at this time slot
      const teacherConflict = await db.timetableSlot.findFirst({
        where: {
          institutionId,
          ...(replaceSlotId ? { id: { not: replaceSlotId } } : {}),
          teacherId: resolvedTeacherId,
          dayOfWeek: normDay as any,
          startTime: { lt: body.endTime },
          endTime: { gt: body.startTime },
          AND: academicScopeFilters(body.academicYearId, body.academicTermId),
        },
        include: { subject: true },
      });

      if (teacherConflict) {
        return NextResponse.json(
          {
            success: false,
            error: `Scheduling conflict: Faculty is already assigned to ${teacherConflict.subject?.name || "another class"} on ${body.dayOfWeek} at ${body.startTime}.`,
          },
          { status: 409 }
        );
      }
    }

    // 4. Check for room conflict if room specified
    if (body.roomNumber && body.roomNumber !== "Main Hall") {
      const roomConflict = await db.timetableSlot.findFirst({
        where: {
          institutionId,
          ...(replaceSlotId ? { id: { not: replaceSlotId } } : {}),
          roomNumber: { equals: body.roomNumber.trim(), mode: "insensitive" },
          dayOfWeek: normDay as any,
          startTime: { lt: body.endTime },
          endTime: { gt: body.startTime },
          AND: academicScopeFilters(body.academicYearId, body.academicTermId),
        },
      });

      if (roomConflict) {
        return NextResponse.json(
          {
            success: false,
            error: `Room conflict: Room ${body.roomNumber} is already occupied on ${body.dayOfWeek} at ${body.startTime}.`,
          },
          { status: 409 }
        );
      }
    }

    const sectionConflict = await db.timetableSlot.findFirst({
      where: {
        institutionId,
        ...(replaceSlotId ? { id: { not: replaceSlotId } } : {}),
        dayOfWeek: normDay as any,
        startTime: { lt: body.endTime },
        endTime: { gt: body.startTime },
        AND: academicScopeFilters(body.academicYearId, body.academicTermId),
        ...(isUuid(body.sectionId)
          ? { sectionId: body.sectionId }
          : {
              courseId: body.courseId || subject.courseId || undefined,
              section: body.section || "A",
            }),
      },
    });
    if (sectionConflict) {
      return NextResponse.json(
        {
          success: false,
          error: `Class/Section conflict: This class section already has a session on ${normDay} at ${sectionConflict.startTime}.`,
        },
        { status: 409 }
      );
    }

    const slot = await createTimetableSlot(institutionId, {
      academicYearId: body.academicYearId,
      academicTermId: body.academicTermId,
      sectionId: body.sectionId || undefined,
      section: body.section || body.sectionId || "A",
      subjectId: body.subjectId,
      teacherId: resolvedTeacherId || undefined,
      periodConfigId: body.periodConfigId,
      dayOfWeek: normDay as any,
      startTime: body.startTime,
      endTime: body.endTime,
      roomNumber: body.roomNumber || "Main Hall",
      remarks: body.remarks,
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
    });

    return NextResponse.json({
      success: true,
      message: "Timetable slot configured successfully.",
      data: slot,
    });
  } catch (error) {
    if (isInternalDatabaseError(error)) {
      return databaseUnavailableResponse();
    }
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ACADEMICS_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (!body.id || !body.subjectId || !body.dayOfWeek || !body.startTime || !body.endTime) {
      return NextResponse.json(
        { success: false, error: "Slot, subject, day, start and end time are required." },
        { status: 400 }
      );
    }

    const normDay = String(body.dayOfWeek).toUpperCase().trim();
    if (!VALID_DAYS.has(normDay) || !isValidScheduleTimeRange(body.startTime, body.endTime)) {
      return NextResponse.json(
        { success: false, error: "Select a valid day and a valid time range." },
        { status: 400 }
      );
    }

    const existing = await db.timetableSlot.findFirst({
      where: { id: body.id, institutionId },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Timetable slot not found or access denied." },
        { status: 404 }
      );
    }

    const subject = await db.subject.findFirst({
      where: { id: body.subjectId, institutionId },
      select: { id: true, courseId: true, semester: true },
    });
    if (!subject) {
      return NextResponse.json(
        { success: false, error: "Subject not found in this institution." },
        { status: 400 }
      );
    }

    let teacher = await db.teacher.findFirst({
      where: { id: body.teacherId, institutionId },
      select: { id: true },
    });
    if (!teacher && body.teacherId) {
      teacher = await db.teacher.findFirst({
        where: { userId: body.teacherId, institutionId },
        select: { id: true },
      });
    }
    if (!teacher) {
      return NextResponse.json(
        { success: false, error: "Teacher not found in this institution." },
        { status: 400 }
      );
    }

    const conflictWhere = {
      institutionId,
      id: { not: body.id },
      dayOfWeek: normDay as any,
      startTime: { lt: body.endTime },
      endTime: { gt: body.startTime },
      AND: academicScopeFilters(body.academicYearId, body.academicTermId),
    };
    const [teacherConflict, roomConflict] = await Promise.all([
      db.timetableSlot.findFirst({
        where: { ...conflictWhere, teacherId: teacher.id },
        include: { subject: true },
      }),
      body.roomNumber && body.roomNumber !== "Main Hall"
        ? db.timetableSlot.findFirst({
            where: { ...conflictWhere, roomNumber: String(body.roomNumber).trim() },
          })
        : Promise.resolve(null),
    ]);

    if (teacherConflict) {
      return NextResponse.json(
        {
          success: false,
          error: `Scheduling conflict: Faculty is already assigned to ${teacherConflict.subject?.name || "another class"} on ${normDay} at ${teacherConflict.startTime}.`,
        },
        { status: 409 }
      );
    }
    if (roomConflict) {
      return NextResponse.json(
        {
          success: false,
          error: `Room conflict: Room ${body.roomNumber} is already occupied on ${normDay} at ${roomConflict.startTime}.`,
        },
        { status: 409 }
      );
    }

    const academicYearId = isUuid(body.academicYearId) ? body.academicYearId : null;
    const academicTermId = isUuid(body.academicTermId) ? body.academicTermId : null;
    const sectionId = isUuid(body.sectionId) ? body.sectionId : null;
    const courseId = body.courseId || subject.courseId || null;
    const periodConfigId = isUuid(body.periodConfigId) ? body.periodConfigId : null;
    const sectionConflict = await db.timetableSlot.findFirst({
      where: {
        institutionId,
        id: { not: body.id },
        dayOfWeek: normDay as any,
        startTime: { lt: body.endTime },
        endTime: { gt: body.startTime },
        AND: academicScopeFilters(body.academicYearId, body.academicTermId),
        ...(sectionId
          ? { sectionId }
          : { courseId: courseId || undefined, section: body.section || "A" }),
      },
    });
    if (sectionConflict) {
      return NextResponse.json(
        {
          success: false,
          error: `Class/Section conflict: This class section already has a session on ${normDay} at ${sectionConflict.startTime}.`,
        },
        { status: 409 }
      );
    }

    const slot = await db.timetableSlot.update({
      where: { id: body.id },
      data: {
        academicYearId,
        academicTermId,
        courseId,
        semester: Number(body.semester) || subject.semester || 1,
        section: body.section || "A",
        sectionId,
        subjectId: subject.id,
        staffId: null,
        teacherId: teacher.id,
        periodConfigId,
        dayOfWeek: normDay as any,
        startTime: body.startTime,
        endTime: body.endTime,
        roomNumber: body.roomNumber ? String(body.roomNumber).trim() : "Main Hall",
        remarks: body.remarks ? String(body.remarks).trim() : null,
      },
      include: {
        subject: true,
        teacher: { include: { user: true } },
        course: true,
        sectionRel: true,
      },
    });

    await recordAuditLog(db, {
      institutionId,
      userId,
      action: "UPDATE_TIMETABLE_SLOT",
      entityType: "TIMETABLE_SLOT",
      entityId: body.id,
    });

    return NextResponse.json({
      success: true,
      message: "Timetable slot updated successfully.",
      data: slot,
    });
  } catch (error) {
    if (isInternalDatabaseError(error)) {
      return databaseUnavailableResponse();
    }
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId, userId, permissions, userRole, institutionType } = await requireActiveSubscription(req);
    await requireWriteReq(req, institutionId);
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);
    if (isSchool && !hasPermission(permissions, PERMISSIONS.ACADEMICS_WRITE, userRole)) {
      throw new ForbiddenError("Forbidden: Missing academics:write permission.");
    }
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
    if (isInternalDatabaseError(error)) {
      return databaseUnavailableResponse();
    }
    return handleAdminApiError(error);
  }
}
