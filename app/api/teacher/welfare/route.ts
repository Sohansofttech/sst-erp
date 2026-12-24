import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ForbiddenError, getSession } from "@/lib/auth/session";
import { TEACHER_AUTH_COOKIE, verifyTeacherSession } from "@/lib/auth/teacher-session";
import { resolveTeacherAssignmentsFromDb } from "@/lib/security/tenant-context";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireSchoolInstitution } from "@/lib/security/school-gate";
import db from "@/lib/db";
import {
  listWelfareOverview,
  createHealthIncident,
  createDisciplineRecord,
  sanitizeHealthIncidentForViewer,
  sanitizeDisciplineRecordForViewer,
} from "@/lib/services/welfare.service";

const teacherCreateSchema = z.discriminatedUnion("recordKind", [
  z.object({
    recordKind: z.literal("HEALTH"),
    studentId: z.string().trim().min(1, "Student is required"),
    category: z.string().trim().min(2).max(50).optional(),
    severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
    summary: z.string().trim().min(3, "Summary is required").max(2000),
    actionTaken: z.string().trim().max(2000).optional().nullable(),
    followUpRequired: z.boolean().optional(),
    sharedWithParent: z.boolean().optional(),
    parentVisibleSummary: z.string().trim().max(1000).optional().nullable(),
  }),
  z.object({
    recordKind: z.literal("DISCIPLINE"),
    studentId: z.string().trim().min(1, "Student is required"),
    recordType: z.string().trim().min(2).max(50).optional(),
    severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
    title: z.string().trim().min(2, "Title is required").max(200),
    summary: z.string().trim().min(3, "Summary is required").max(2000),
    actionTaken: z.string().trim().max(2000).optional().nullable(),
    followUpRequired: z.boolean().optional(),
    sharedWithParent: z.boolean().optional(),
    parentVisibleSummary: z.string().trim().max(1000).optional().nullable(),
  }),
]);

async function resolveTeacherAuth(req: NextRequest) {
  const teacherToken = req.cookies.get(TEACHER_AUTH_COOKIE)?.value;
  if (teacherToken) {
    const tSession = await verifyTeacherSession(teacherToken);
    if (tSession) {
      return {
        userId: tSession.userId,
        teacherId: tSession.teacherId,
        institutionId: tSession.institutionId,
        role: "TEACHER",
        activeRole: tSession.activeRole,
        fullName: tSession.fullName,
        department: tSession.department,
        designation: tSession.designation,
        permissions: [] as string[],
        fromTeacherCookie: true,
      };
    }
  }

  const mainSession = await getSession(req);
  if (!mainSession) {
    return null;
  }
  const roleUpper = (mainSession.role || "").toUpperCase();
  if (roleUpper !== "TEACHER") {
    return { forbidden: true } as const;
  }

  const teacher = await db.teacher.findFirst({
    where: { institutionId: mainSession.institutionId, userId: mainSession.userId },
    select: {
      id: true,
      department: true,
      designation: true,
      user: { select: { fullName: true } },
    },
  });

  return {
    userId: mainSession.userId,
    teacherId: teacher?.id || null,
    institutionId: mainSession.institutionId,
    role: roleUpper,
    activeRole: null as string | null,
    fullName: teacher?.user?.fullName || mainSession.fullName || mainSession.email,
    department: teacher?.department || undefined,
    designation: teacher?.designation || undefined,
    permissions: mainSession.permissions || [],
    fromTeacherCookie: false,
  };
}

async function resolveClassTeacherSectionIds(
  institutionId: string,
  teacherId: string | null,
  userId: string
): Promise<string[]> {
  const staffRows = await db.staff
    .findMany({
      where: { institutionId, userId },
      select: { id: true },
    })
    .catch(() => [] as Array<{ id: string }>);

  const candidateIds = Array.from(
    new Set([...staffRows.map((s) => s.id), teacherId, userId].filter((id): id is string => Boolean(id)))
  );
  if (candidateIds.length === 0) return [];

  const classTeacherSections = await db.section.findMany({
    where: {
      institutionId,
      classTeacherStaffId: { in: candidateIds },
      status: "ACTIVE",
    },
    select: { id: true },
  });

  return Array.from(new Set(classTeacherSections.map((s) => s.id)));
}

async function assertClassTeacherWelfareAccess(
  auth: Exclude<Awaited<ReturnType<typeof resolveTeacherAuth>>, null | { forbidden: true }>
): Promise<string[]> {
  if (auth.fromTeacherCookie && auth.activeRole !== "class_teacher") {
    throw new ForbiddenError(
      "Forbidden: Health & Welfare can only be managed in the Class Teacher workspace."
    );
  }

  const assignments = await resolveTeacherAssignmentsFromDb(
    auth.teacherId || auth.userId,
    auth.userId,
    auth.institutionId,
    auth.department,
    auth.designation
  );

  if (!assignments.roles.includes("class_teacher")) {
    throw new ForbiddenError(
      "Forbidden: Health & Welfare can only be managed by an assigned Class Teacher."
    );
  }

  const sectionIds = await resolveClassTeacherSectionIds(
    auth.institutionId,
    auth.teacherId,
    auth.userId
  );
  if (sectionIds.length === 0) {
    throw new ForbiddenError(
      "Forbidden: No active homeroom section is assigned for Health & Welfare access."
    );
  }

  return sectionIds;
}

export async function GET(req: NextRequest) {
  try {
    const auth = await resolveTeacherAuth(req);
    if (!auth) {
      return NextResponse.json({ success: false, error: "Authentication required." }, { status: 401 });
    }
    if ("forbidden" in auth) {
      return NextResponse.json({ success: false, error: "Only Class Teachers may manage Student Health & Welfare here." }, { status: 403 });
    }
    await requireSchoolInstitution(auth.institutionId, "Student Welfare");
    const sectionIds = await assertClassTeacherWelfareAccess(auth);

    const studentId = req.nextUrl.searchParams.get("studentId")?.trim() || null;

    const data = await listWelfareOverview({
      institutionId: auth.institutionId,
      sectionIds,
      studentId,
      viewer: {
        userId: auth.userId,
        role: auth.role,
        permissions: auth.permissions,
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        ...data,
        privacyNotice:
          auth.permissions.includes(PERMISSIONS.WELFARE_READ)
            ? "Executive Welfare View — confidential counsellor notes visible."
            : "Class-Teacher Welfare View — confidential medical & safeguarding notes are automatically redacted.",
      },
    });
  } catch (error: any) {
    if (error instanceof ForbiddenError || error?.name === "ForbiddenError") {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 403 }
      );
    }
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to load teacher welfare records." },
      { status: error?.statusCode || 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await resolveTeacherAuth(req);
    if (!auth) {
      return NextResponse.json({ success: false, error: "Authentication required." }, { status: 401 });
    }
    if ("forbidden" in auth) {
      return NextResponse.json({ success: false, error: "Only Class Teachers may submit Health & Welfare referrals." }, { status: 403 });
    }
    await requireSchoolInstitution(auth.institutionId, "Student Welfare");
    const sectionIds = await assertClassTeacherWelfareAccess(auth);

    const body = await req.json().catch(() => ({}));
    const parsed = teacherCreateSchema.parse(body);

    const homeroomStudent = await db.student.findFirst({
      where: {
        id: parsed.studentId,
        institutionId: auth.institutionId,
        currentSectionId: { in: sectionIds },
      },
      select: { id: true },
    });
    if (!homeroomStudent) {
      return NextResponse.json(
        {
          success: false,
          error: "Forbidden: Class Teachers can only log Health & Welfare records for students in their homeroom section.",
        },
        { status: 403 }
      );
    }

    const viewer = { userId: auth.userId, role: auth.role, permissions: auth.permissions };

    if (parsed.recordKind === "HEALTH") {
      const created = await createHealthIncident({
        institutionId: auth.institutionId,
        studentId: parsed.studentId,
        category: parsed.category,
        severity: parsed.severity,
        summary: parsed.summary,
        actionTaken: parsed.actionTaken,
        isConfidential: true,
        sharedWithParent: parsed.sharedWithParent ?? false,
        parentVisibleSummary: parsed.parentVisibleSummary,
        followUpRequired: parsed.followUpRequired,
        actor: { userId: auth.userId, role: auth.role, fullName: auth.fullName },
      });
      return NextResponse.json(
        { success: true, data: sanitizeHealthIncidentForViewer(created, viewer) },
        { status: 201 }
      );
    }

    const created = await createDisciplineRecord({
      institutionId: auth.institutionId,
      studentId: parsed.studentId,
      recordType: parsed.recordType,
      severity: parsed.severity,
      title: parsed.title,
      summary: parsed.summary,
      actionTaken: parsed.actionTaken,
      isConfidential: true,
      sharedWithParent: parsed.sharedWithParent ?? false,
      parentVisibleSummary: parsed.parentVisibleSummary,
      followUpRequired: parsed.followUpRequired,
      actor: { userId: auth.userId, role: auth.role, fullName: auth.fullName },
    });
    return NextResponse.json(
      { success: true, data: sanitizeDisciplineRecordForViewer(created, viewer) },
      { status: 201 }
    );
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, error: error.issues[0]?.message || "Invalid input payload." },
        { status: 400 }
      );
    }
    if (error instanceof ForbiddenError || error?.name === "ForbiddenError") {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 403 }
      );
    }
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to log student welfare incident." },
      { status: error?.statusCode || 400 }
    );
  }
}
