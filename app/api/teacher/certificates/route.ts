import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { getSession, requireAuth } from "@/lib/auth/session";
import { TEACHER_AUTH_COOKIE, verifyTeacherSession } from "@/lib/auth/teacher-session";
import { apiErrorResponse } from "@/lib/api/response";
import { createCertificateApplication, CertificateServiceError } from "@/lib/services/certificate.service";

const ALLOWED_SERVICE_CERT_TYPES = new Set([
  "EXPERIENCE",
  "EMPLOYMENT_VERIFICATION",
  "SERVICE",
  "NOC",
  "CHARACTER",
  "SALARY_CERTIFICATE",
  "OTHER",
]);

interface ResolvedTeacherActor {
  institutionId: string;
  userId: string;
  teacherId: string;
  employeeId: string;
  teacherName: string;
  department: string;
  designation: string;
  staffId: string | null;
}

async function resolveTeacherActor(req: NextRequest): Promise<ResolvedTeacherActor> {
  const teacherToken = req.cookies.get(TEACHER_AUTH_COOKIE)?.value;
  let userId = "";
  let institutionId = "";
  let email = "";
  let fallbackName = "";

  if (teacherToken) {
    try {
      const tSession = await verifyTeacherSession(teacherToken);
      if (tSession?.userId && tSession?.institutionId) {
        userId = tSession.userId;
        institutionId = tSession.institutionId;
        email = tSession.email || "";
        fallbackName = tSession.fullName || "";
      }
    } catch {
      // Fall through to primary session
    }
  }

  if (!userId || !institutionId) {
    try {
      const session = await getSession(req);
      if (session && session.role === "TEACHER") {
        userId = session.userId;
        institutionId = session.institutionId;
        email = session.email || "";
        fallbackName = session.fullName || "";
      }
    } catch {
      // Fall through to requireAuth for standard 401
    }
  }

  if (!userId || !institutionId) {
    const session = await requireAuth(req);
    if (session.role !== "TEACHER") {
      throw Object.assign(
        new Error("Forbidden: Only faculty members may access teacher certificate workflows."),
        { name: "ForbiddenError", statusCode: 403 }
      );
    }
    userId = session.userId;
    institutionId = session.institutionId;
    email = session.email || "";
    fallbackName = session.fullName || "";
  }

  const teacher = await db.teacher.findFirst({
    where: { institutionId, userId },
    include: { user: { select: { fullName: true, email: true, isActive: true, status: true } } },
  });

  if (!teacher || teacher.user?.isActive === false || teacher.user?.status === "INACTIVE") {
    throw Object.assign(
      new Error("Forbidden: Active faculty profile not found for this institution."),
      { name: "ForbiddenError", statusCode: 403 }
    );
  }

  const staffEmail = teacher.user?.email || email || "";
  const staff = await db.staff
    .findFirst({
      where: {
        institutionId,
        OR: [
          { userId },
          ...(staffEmail ? [{ email: staffEmail }] : []),
          { staffEmployeeId: teacher.employeeId },
        ],
      },
      select: { id: true },
    })
    .catch(() => null);

  return {
    institutionId,
    userId,
    teacherId: teacher.id,
    employeeId: teacher.employeeId,
    teacherName: teacher.user?.fullName || fallbackName || "Faculty Member",
    department: teacher.department,
    designation: teacher.designation,
    staffId: staff?.id || null,
  };
}

async function getTeacherEligibleStudents(actor: ResolvedTeacherActor) {
  const [timetableSlots, mentoringRecords, classSections] = await Promise.all([
    db.timetableSlot.findMany({
      where: {
        institutionId: actor.institutionId,
        status: "ACTIVE",
        OR: [
          { teacherId: actor.teacherId },
          ...(actor.staffId ? [{ staffId: actor.staffId }] : []),
        ],
      },
      select: {
        sectionId: true,
        courseId: true,
        semester: true,
        section: true,
      },
    }),
    db.mentoringRecord.findMany({
      where: {
        institutionId: actor.institutionId,
        mentorTeacherId: actor.teacherId,
      },
      select: { studentId: true },
    }),
    actor.staffId
      ? db.section.findMany({
          where: {
            institutionId: actor.institutionId,
            classTeacherStaffId: actor.staffId,
          },
          select: { id: true },
        })
      : Promise.resolve([]),
  ]);

  const mentoredIds = Array.from(new Set(mentoringRecords.map((m) => m.studentId).filter(Boolean)));
  const assignedSectionIds = Array.from(
    new Set([
      ...classSections.map((s) => s.id),
      ...timetableSlots.map((s) => s.sectionId).filter((v): v is string => Boolean(v)),
    ])
  );

  const courseSectionConditions = timetableSlots
    .filter((s) => Boolean(s.courseId))
    .map((s) => ({
      currentCourseId: s.courseId!,
      ...(s.semester ? { currentSemester: s.semester } : {}),
      ...(s.section ? { currentSection: { equals: s.section, mode: "insensitive" as const } } : {}),
    }));

  const orFilters: any[] = [];
  if (mentoredIds.length > 0) orFilters.push({ id: { in: mentoredIds } });
  if (assignedSectionIds.length > 0) orFilters.push({ currentSectionId: { in: assignedSectionIds } });
  if (courseSectionConditions.length > 0) orFilters.push(...courseSectionConditions);

  if (orFilters.length === 0) {
    return [];
  }

  return db.student.findMany({
    where: {
      institutionId: actor.institutionId,
      status: "ACTIVE",
      OR: orFilters,
    },
    select: {
      id: true,
      fullName: true,
      firstName: true,
      lastName: true,
      rollNumber: true,
      admissionNumber: true,
      currentSemester: true,
      currentSection: true,
      currentClassId: true,
      currentCourseId: true,
    },
    orderBy: { rollNumber: "asc" },
    take: 250,
  });
}

export async function GET(req: NextRequest) {
  try {
    const actor = await resolveTeacherActor(req);
    const students = await getTeacherEligibleStudents(actor);
    const studentIds = students.map((s) => s.id);

    const [templates, studentRequests, serviceRequests] = await Promise.all([
      db.certificateTemplate.findMany({
        where: { institutionId: actor.institutionId, isActive: true },
        select: { id: true, name: true, code: true, type: true, description: true },
        orderBy: { name: "asc" },
      }),
      studentIds.length > 0
        ? db.certificateApplication.findMany({
            where: {
              institutionId: actor.institutionId,
              studentId: { in: studentIds },
            },
            include: {
              template: { select: { id: true, name: true, code: true, type: true } },
            },
            orderBy: { submittedAt: "desc" },
            take: 100,
          })
        : Promise.resolve([]),
      db.approvalRequest.findMany({
        where: {
          institutionId: actor.institutionId,
          userId: actor.userId,
          requestType: "TEACHER_CERTIFICATE_REQUEST",
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);

    const studentMap = new Map(
      students.map((s) => [
        s.id,
        {
          id: s.id,
          fullName:
            s.fullName || [s.firstName, s.lastName].filter(Boolean).join(" ").trim() || "Student",
          rollNumber: s.rollNumber,
          admissionNumber: s.admissionNumber,
          currentSection: s.currentSection,
        },
      ])
    );

    return NextResponse.json({
      success: true,
      data: {
        teacher: {
          teacherId: actor.teacherId,
          employeeId: actor.employeeId,
          fullName: actor.teacherName,
          department: actor.department,
          designation: actor.designation,
        },
        students: Array.from(studentMap.values()),
        templates,
        studentRequests: studentRequests.map((r) => ({
          ...r,
          student: studentMap.get(r.studentId) || null,
        })),
        serviceRequests: serviceRequests.map((r) => {
          let payload: any = {};
          try {
            payload = JSON.parse(r.requestedDataJson || "{}");
          } catch {}
          return {
            id: r.id,
            title: r.title,
            status: r.status,
            adminRemarks: r.adminRemarks,
            createdAt: r.createdAt,
            reviewedAt: r.reviewedAt,
            certificateType: payload.certificateType || "SERVICE",
            purpose: payload.purpose || "",
            remarks: payload.remarks || "",
          };
        }),
      },
    });
  } catch (err: any) {
    return apiErrorResponse(err, "Failed to load teacher certificate workflows.");
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await resolveTeacherActor(req);
    const body = await req.json().catch(() => ({}));
    const mode = body?.mode === "SELF_SERVICE" ? "SELF_SERVICE" : "STUDENT_REQUEST";

    if (mode === "STUDENT_REQUEST") {
      const studentId = typeof body?.studentId === "string" ? body.studentId.trim() : "";
      const templateId = typeof body?.templateId === "string" ? body.templateId.trim() : "";
      const purpose = typeof body?.purpose === "string" ? body.purpose.trim() : "";
      const remarksInput = typeof body?.remarks === "string" ? body.remarks.trim() : "";

      if (!studentId || !templateId || !purpose) {
        return NextResponse.json(
          {
            success: false,
            error: "Student, certificate template, and purpose are required.",
          },
          { status: 400 }
        );
      }

      const eligibleStudents = await getTeacherEligibleStudents(actor);
      if (!eligibleStudents.some((s) => s.id === studentId)) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Forbidden: You can only submit student certificate requests for students you teach or mentor.",
          },
          { status: 403 }
        );
      }

      const facultyTag = `[Requested by Faculty: ${actor.teacherName} (${actor.employeeId})]`;
      const combinedRemarks = remarksInput ? `${remarksInput} ${facultyTag}` : facultyTag;

      const created = await createCertificateApplication(actor.institutionId, actor.userId, {
        templateId,
        studentId,
        purpose,
        remarks: combinedRemarks,
        priority: body?.priority,
      });

      return NextResponse.json({
        success: true,
        message: `Student certificate request ${created.applicationNumber} submitted for admin approval.`,
        data: created,
      });
    }

    // Teacher self-service employment / service certificate request
    const certificateType =
      typeof body?.certificateType === "string"
        ? body.certificateType.trim().toUpperCase()
        : "";
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    const purpose = typeof body?.purpose === "string" ? body.purpose.trim() : "";
    const remarks = typeof body?.remarks === "string" ? body.remarks.trim() : "";

    if (!ALLOWED_SERVICE_CERT_TYPES.has(certificateType) || purpose.length < 3) {
      return NextResponse.json(
        {
          success: false,
          error: "Valid certificate type and purpose (minimum 3 characters) are required.",
        },
        { status: 400 }
      );
    }

    const existingPending = await db.approvalRequest.findMany({
      where: {
        institutionId: actor.institutionId,
        userId: actor.userId,
        requestType: "TEACHER_CERTIFICATE_REQUEST",
        status: "PENDING",
      },
      select: { requestedDataJson: true },
    });

    const hasDuplicate = existingPending.some((row) => {
      try {
        const parsed = JSON.parse(row.requestedDataJson || "{}");
        return parsed?.certificateType === certificateType;
      } catch {
        return false;
      }
    });

    if (hasDuplicate) {
      return NextResponse.json(
        {
          success: false,
          error: `A pending ${certificateType.replace(/_/g, " ")} certificate request already exists.`,
        },
        { status: 409 }
      );
    }

    const displayTitle =
      title || `${certificateType.replace(/_/g, " ")} Certificate (${actor.teacherName})`;

    const created = await db.approvalRequest.create({
      data: {
        institutionId: actor.institutionId,
        userId: actor.userId,
        requestType: "TEACHER_CERTIFICATE_REQUEST",
        title: displayTitle,
        requestedDataJson: JSON.stringify({
          teacherId: actor.teacherId,
          employeeId: actor.employeeId,
          teacherName: actor.teacherName,
          department: actor.department,
          designation: actor.designation,
          certificateType,
          title: displayTitle,
          purpose,
          remarks,
        }),
        status: "PENDING",
      },
    });

    await db.auditLog
      .create({
        data: {
          institutionId: actor.institutionId,
          userId: actor.userId,
          action: "TEACHER_CERTIFICATE_REQUEST_SUBMITTED",
          entityType: "APPROVAL_REQUEST",
          entityId: created.id,
          newValuesJson: JSON.stringify({
            certificateType,
            title: displayTitle,
            employeeId: actor.employeeId,
          }),
        },
      })
      .catch(() => {});

    return NextResponse.json({
      success: true,
      message: "Employment / service certificate request submitted for Institution Admin approval.",
      data: created,
    });
  } catch (err: any) {
    if (err instanceof CertificateServiceError) {
      return NextResponse.json(
        { success: false, error: err.message },
        { status: err.statusCode }
      );
    }
    return apiErrorResponse(err, "Failed to submit teacher certificate request.");
  }
}
