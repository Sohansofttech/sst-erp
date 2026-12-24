import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { resolveAuthorizedDivisionFilter } from "@/lib/security/division-context";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { ForbiddenError } from "@/lib/auth/session";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";
import {
  getAttendanceRecords,
  markStudentAttendance,
} from "@/lib/services/institution-admin.service";
import {
  calculateAttendance,
  calculateSubjectWiseAttendance,
  calculateMonthlyAttendance,
  summarizeDailyStudentAttendanceHeadcount,
  RawAttendanceRecord,
} from "@/lib/services/attendance-calculator";
import { loadInstitutionCalendarExclusions } from "@/lib/services/attendance-calendar-context";

async function isTeacherAttendanceSessionLocked(
  institutionId: string,
  params: { dateKey: string; subjectId?: string | null }
): Promise<boolean> {
  const logs = await db.auditLog
    .findMany({
      where: {
        institutionId,
        entityType: "ATTENDANCE_SESSION",
      },
      orderBy: { createdAt: "desc" },
      take: 150,
      select: { entityId: true, newValuesJson: true },
    })
    .catch(() => []);

  const compactDate = params.dateKey.replace(/-/g, "");
  for (const row of logs) {
    if (!row.newValuesJson) continue;
    try {
      const parsed = JSON.parse(row.newValuesJson);
      const status = String(parsed?.status || "").toLowerCase();
      const rowDate = typeof parsed?.date === "string" ? parsed.date.slice(0, 10) : "";
      const rowSubject = typeof parsed?.subjectId === "string" ? parsed.subjectId : "";
      const dateMatches =
        rowDate === params.dateKey ||
        (row.entityId && compactDate && row.entityId.includes(compactDate));
      const subjectMatches =
        !params.subjectId || !rowSubject || rowSubject === params.subjectId;
      if (dateMatches && subjectMatches) {
        return status === "locked";
      }
    } catch {
      // Ignore malformed audit entries
    }
  }
  return false;
}

export async function GET(req: NextRequest) {
  try {
    const { context, divisionId } = await resolveAuthorizedDivisionFilter(req, {
      requiredPermission: PERMISSIONS.ATTENDANCE_READ,
    });
    const institutionId = context.institutionId;
    await requireReadReq(req, institutionId);
    const isSchool =
      context.institutionType !== undefined
        ? isSchoolInstitution(context.institutionType)
        : await isSchoolInstitutionId(institutionId);
    if (!isSchool && !hasPermission(context.permissions, PERMISSIONS.ADMIN_ALL, context.userRole)) {
      throw new ForbiddenError("Forbidden: Attendance access requires administrator privileges.");
    }
    const studentId = req.nextUrl.searchParams.get("studentId") || undefined;
    const subjectId = req.nextUrl.searchParams.get("subjectId") || undefined;
    const academicYearId = req.nextUrl.searchParams.get("academicYearId") || undefined;
    const semesterStr = req.nextUrl.searchParams.get("semester");
    const semester = semesterStr ? parseInt(semesterStr, 10) : undefined;
    const classId = req.nextUrl.searchParams.get("classId") || undefined;
    const startDateStr = req.nextUrl.searchParams.get("startDate") || undefined;
    const endDateStr = req.nextUrl.searchParams.get("endDate") || undefined;
    const dateStr = req.nextUrl.searchParams.get("date") || undefined;

    const records = await getAttendanceRecords(institutionId, {
      studentId,
      subjectId,
      academicYearId,
      semester,
      classId,
      divisionId,
      startDate: startDateStr ? new Date(startDateStr) : undefined,
      endDate: endDateStr ? new Date(endDateStr) : undefined,
      date: dateStr ? new Date(dateStr) : undefined,
    });

    // Compute centralized attendance metrics for this filtered set
    const rawItems: RawAttendanceRecord[] = records.map((r: any) => ({
      id: r.id,
      studentId: r.studentId,
      institutionId: r.institutionId,
      subjectId: r.subjectId,
      subjectCode: r.subject?.code || "SUB",
      subjectName: r.subject?.name || "Subject",
      date: r.date,
      status: r.status,
      remarks: r.remarks,
      recordedAt: r.recordedAt,
    }));

    const exclusions = isSchool
      ? await loadInstitutionCalendarExclusions(institutionId, academicYearId)
      : undefined;
    const calcOptions = exclusions
      ? {
          holidayDates: exclusions.holidayDates,
          weekendDays: exclusions.weekendDays,
        }
      : undefined;

    const metrics = calculateAttendance(rawItems, calcOptions);
    const dailyHeadcount = summarizeDailyStudentAttendanceHeadcount(rawItems, calcOptions);
    const subjectWise = calculateSubjectWiseAttendance(rawItems, calcOptions);
    const monthly = calculateMonthlyAttendance(rawItems, calcOptions);

    return NextResponse.json({
      success: true,
      institutionId,
      data: records,
      metrics,
      dailyHeadcount,
      subjectWise,
      monthly,
      ...(exclusions ? { calendarExclusions: exclusions } : {}),
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId, permissions, userRole, institutionType } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ATTENDANCE_WRITE,
    });
    await requireWriteReq(req, institutionId);
    const isSchool =
      institutionType !== undefined
        ? isSchoolInstitution(institutionType)
        : await isSchoolInstitutionId(institutionId);
    if (!isSchool && !hasPermission(permissions, PERMISSIONS.ADMIN_ALL, userRole)) {
      throw new ForbiddenError("Forbidden: Attendance modification requires administrator privileges.");
    }
    const body = await req.json();

    // 1. Direct Attendance Correction for a single record
    if (body.recordId && body.status) {
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      if (reason.length < 3) {
        return NextResponse.json(
          {
            success: false,
            error: "A correction reason is required when modifying an attendance record.",
          },
          { status: 400 }
        );
      }

      const existing = await db.attendanceRecord.findFirst({
        where: { id: body.recordId, institutionId },
        include: { student: { select: { fullName: true, firstName: true } } },
      });

      if (!existing) {
        return NextResponse.json(
          { success: false, error: "Attendance record not found in this institution." },
          { status: 404 }
        );
      }

      const existingDateKey = existing.date ? existing.date.toISOString().slice(0, 10) : "";
      if (
        existingDateKey &&
        (await isTeacherAttendanceSessionLocked(institutionId, {
          dateKey: existingDateKey,
          subjectId: existing.subjectId,
        }))
      ) {
        return NextResponse.json(
          {
            success: false,
            error:
              "This attendance session has been locked by the teacher and cannot be modified.",
          },
          { status: 409 }
        );
      }

      const updateResult = await db.attendanceRecord.updateMany({
        where: { id: body.recordId, institutionId },
        data: {
          status: body.status,
          remarks: body.remarks || reason || existing.remarks,
        },
      });
      if (updateResult.count === 0) {
        return NextResponse.json(
          { success: false, error: "Attendance record not found in this institution." },
          { status: 404 }
        );
      }
      const updated = await db.attendanceRecord.findFirst({
        where: { id: body.recordId, institutionId },
      });

      // Institutional Audit Log entry for attendance correction
      try {
        await db.auditLog.create({
          data: {
            institutionId,
            userId,
            action: "ATTENDANCE_CORRECTED",
            entityType: "ATTENDANCE_RECORD",
            entityId: body.recordId,
            newValuesJson: JSON.stringify({
              oldStatus: existing.status,
              newStatus: body.status,
              reason,
              subjectId: existing.subjectId,
              studentId: existing.studentId,
              studentName: existing.student?.fullName || existing.student?.firstName,
            }),
          },
        });
      } catch (auditErr: any) {
        console.warn("[POST /api/admin/attendance] Audit log warning:", auditErr.message);
      }

      return NextResponse.json({
        success: true,
        message: "Attendance record successfully corrected and logged in audit history.",
        data: updated,
      });
    }

    // 2. Batch Admin Proxy / Correction Attendance Marking
    if (!Array.isArray(body.records) || body.records.length === 0) {
      return NextResponse.json(
        { success: false, error: "A recordId & status or an array of attendance records is required." },
        { status: 400 }
      );
    }

    const proxyReason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (proxyReason.length < 3) {
      return NextResponse.json(
        {
          success: false,
          error:
            "A mandatory correction/proxy reason (minimum 3 characters) is required for Institution Admin attendance marking.",
        },
        { status: 400 }
      );
    }

    const defaultSubjectId =
      typeof body.subjectId === "string" && body.subjectId.trim() ? body.subjectId.trim() : "";
    const missingSubjectRow = body.records.some(
      (r: any) => !(typeof r?.subjectId === "string" && r.subjectId.trim()) && !defaultSubjectId
    );
    if (missingSubjectRow) {
      return NextResponse.json(
        {
          success: false,
          error: "Subject / period context (subjectId) is required for proxy attendance marking.",
        },
        { status: 400 }
      );
    }

    const targetSubjectIds = Array.from(
      new Set(
        body.records
          .map((r: any) =>
            typeof r?.subjectId === "string" && r.subjectId.trim()
              ? r.subjectId.trim()
              : defaultSubjectId
          )
          .filter(Boolean)
      )
    ) as string[];

    const matchedSubjects = await db.subject.findMany({
      where: { institutionId, id: { in: targetSubjectIds } },
      select: { id: true },
    });
    if (matchedSubjects.length !== targetSubjectIds.length) {
      return NextResponse.json(
        {
          success: false,
          error: "Selected subject does not belong to this institution.",
        },
        { status: 400 }
      );
    }

    const targetDateRaw = body.date || body.records[0]?.date || new Date();
    const targetDateObj = new Date(targetDateRaw);
    if (Number.isNaN(targetDateObj.getTime())) {
      return NextResponse.json(
        { success: false, error: "Invalid attendance date." },
        { status: 400 }
      );
    }
    const targetDateKey = targetDateObj.toISOString().slice(0, 10);

    for (const subId of targetSubjectIds) {
      if (
        await isTeacherAttendanceSessionLocked(institutionId, {
          dateKey: targetDateKey,
          subjectId: subId,
        })
      ) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Teacher attendance register for this date and subject is locked and cannot be overwritten.",
          },
          { status: 409 }
        );
      }
    }

    const formattedRecords = body.records.map((r: any) => {
      const baseRemark = typeof r.remarks === "string" && r.remarks.trim() ? r.remarks.trim() : "";
      const combinedRemark = baseRemark
        ? baseRemark.includes(proxyReason)
          ? baseRemark
          : `${baseRemark} [Admin Proxy: ${proxyReason}]`
        : `[Admin Proxy: ${proxyReason}]`;
      return {
        studentId: r.studentId,
        sectionId: r.sectionId || body.sectionId,
        subjectId: r.subjectId || defaultSubjectId,
        date: new Date(r.date || targetDateObj),
        status: r.status,
        recordedByUserId: userId,
        remarks: combinedRemark,
      };
    });

    const results = await markStudentAttendance(institutionId, formattedRecords);

    try {
      await db.auditLog.create({
        data: {
          institutionId,
          userId,
          action: "ATTENDANCE_PROXY_MARKED",
          entityType: "ATTENDANCE_REGISTER",
          entityId: targetSubjectIds[0] || institutionId,
          newValuesJson: JSON.stringify({
            mode: "ADMIN_PROXY_OR_CORRECTION",
            reason: proxyReason,
            subjectIds: targetSubjectIds,
            session: typeof body.session === "string" ? body.session : "Full Day",
            date: targetDateKey,
            classId: body.classId || null,
            sectionId: body.sectionId || null,
            studentCount: results.length,
          }),
        },
      });
    } catch (auditErr: any) {
      console.warn("[POST /api/admin/attendance] Proxy audit log warning:", auditErr.message);
    }

    return NextResponse.json({
      success: true,
      message: `Proxy/correction attendance saved for ${results.length} student(s) with audit trail.`,
      data: results,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
