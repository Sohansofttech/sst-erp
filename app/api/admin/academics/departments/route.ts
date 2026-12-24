import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { getDepartments, createDepartment, updateDepartment, adminDepartmentsCache } from "@/lib/services/institution-admin.service";
import { isValidEmail, isValidPhone } from "@/lib/student/profile-correction";
import db from "@/lib/db";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";


export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, { requiredFeature: "departments" });
    await requireReadReq(req, institutionId);
    const departments = await getDepartments(institutionId);

    return NextResponse.json({
      success: true,
      data: departments,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, { requiredFeature: "departments" });
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (!body.name?.trim() || !body.code?.trim()) {
      return NextResponse.json(
        { success: false, error: "Department name and code are required." },
        { status: 400 }
      );
    }
    if (!body.hodName?.trim()) {
      return NextResponse.json(
        { success: false, error: "Head of Department (HOD) is required." },
        { status: 400 }
      );
    }
    const cleanEmail = typeof body.hodEmail === "string" ? body.hodEmail.trim().toLowerCase() : "";
    if (!cleanEmail || !isValidEmail(cleanEmail)) {
      return NextResponse.json(
        { success: false, error: "A valid Official Department Email is required." },
        { status: 400 }
      );
    }
    const cleanPhone = typeof body.hodPhone === "string" ? body.hodPhone.trim() : "";
    if (!cleanPhone || !isValidPhone(cleanPhone)) {
      return NextResponse.json(
        { success: false, error: "A valid Department Contact Number is required (7-15 digits)." },
        { status: 400 }
      );
    }

    const dept = await createDepartment(institutionId, body);
    return NextResponse.json({
      success: true,
      message: "Department created successfully.",
      data: dept,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, { requiredFeature: "departments" });
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (!body?.id) {
      return NextResponse.json({ success: false, error: "Department ID required." }, { status: 400 });
    }

    const updated = await updateDepartment(institutionId, body);

    return NextResponse.json({
      success: true,
      message: "Department updated successfully.",
      data: updated,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, { requiredFeature: "departments" });
    await requireWriteReq(req, institutionId);
    const id = req.nextUrl.searchParams.get("id");
    const name = req.nextUrl.searchParams.get("name");

    if (!id && !name) {
      return NextResponse.json({ success: false, error: "Department ID or name required." }, { status: 400 });
    }

    const isUuidId = Boolean(id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
    let deptRecord: { id: string; name: string; code: string } | null = null;
    if (isUuidId && id) {
      deptRecord = await db.department.findFirst({
        where: { id, institutionId },
        select: { id: true, name: true, code: true },
      });
    }

    const targetNames = Array.from(
      new Set([name, deptRecord?.name, deptRecord?.code].filter((v): v is string => Boolean(v && v.trim()))),
    );

    const [linkedCourses, linkedSubjects, linkedStudents, linkedStaff, linkedTeachers, linkedAdmissions] =
      await Promise.all([
        db.course.count({
          where: {
            institutionId,
            OR: [
              ...(isUuidId && id ? [{ departmentId: id }] : []),
              ...(targetNames.length > 0 ? [{ department: { in: targetNames } }] : []),
            ],
          },
        }),
        isUuidId && id
          ? db.subject.count({ where: { institutionId, departmentId: id } })
          : Promise.resolve(0),
        isUuidId && id
          ? db.student.count({ where: { institutionId, currentDepartmentId: id } })
          : Promise.resolve(0),
        isUuidId && id
          ? db.staff.count({ where: { institutionId, departmentId: id } })
          : Promise.resolve(0),
        targetNames.length > 0
          ? db.teacher.count({ where: { institutionId, department: { in: targetNames } } })
          : Promise.resolve(0),
        isUuidId && id
          ? db.admissionApplication.count({ where: { institutionId, departmentId: id } }).catch(() => 0)
          : Promise.resolve(0),
      ]);

    const blockers: string[] = [];
    if (linkedCourses > 0) blockers.push(`${linkedCourses} course(s)`);
    if (linkedSubjects > 0) blockers.push(`${linkedSubjects} subject(s)`);
    if (linkedStudents > 0) blockers.push(`${linkedStudents} student(s)`);
    if (linkedStaff > 0) blockers.push(`${linkedStaff} staff member(s)`);
    if (linkedTeachers > 0) blockers.push(`${linkedTeachers} teacher(s)`);
    if (linkedAdmissions > 0) blockers.push(`${linkedAdmissions} admission application(s)`);

    if (blockers.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot delete department because ${blockers.join(", ")} are linked to it. Reassign or remove linked records first.`,
        },
        { status: 409 }
      );
    }

    if (isUuidId && id) {
      await db.department.deleteMany({ where: { id, institutionId } });
    }

    adminDepartmentsCache.delete(institutionId);

    return NextResponse.json({ success: true, message: "Department deleted successfully." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
