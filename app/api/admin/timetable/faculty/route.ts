import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { resolveAuthorizedDivisionFilter } from "@/lib/security/division-context";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { requireReadReq } from "@/lib/security/support-access";
import { resolveFacultyDivision } from "@/lib/timetable/faculty-scope";
import { isInternalDatabaseError } from "@/lib/api/response";

function databaseUnavailableResponse() {
  return NextResponse.json(
    {
      success: false,
      error: "Faculty data is temporarily unavailable due to a database configuration issue. Please contact your system administrator.",
      code: "FACULTY_DATABASE_UNAVAILABLE",
    },
    { status: 503 }
  );
}

export async function GET(req: NextRequest) {
  try {
    const {
      context: { institutionId },
      context,
      divisionId,
    } = await resolveAuthorizedDivisionFilter(req);
    await requireReadReq(req, institutionId);

    const [teachers, users, departments] = await Promise.all([
      db.teacher.findMany({
        where: { institutionId },
        select: {
          id: true,
          userId: true,
          employeeId: true,
          department: true,
          designation: true,
        },
        orderBy: [{ department: "asc" }, { employeeId: "asc" }],
      }),
      db.user.findMany({
        where: { institutionId, isActive: true, status: "ACTIVE" },
        select: { id: true, fullName: true, name: true },
      }),
      db.department.findMany({
        where: { institutionId, status: "ACTIVE" },
        select: { id: true, name: true, code: true, divisionId: true },
      }),
    ]);

    const activeUsersById = new Map(users.map((user) => [user.id, user]));
    const activeTeachers = teachers.filter((teacher) => activeUsersById.has(teacher.userId));
    const userIds = activeTeachers.map((teacher) => teacher.userId);
    const staffRecords = userIds.length
      ? await db.staff.findMany({
          where: { institutionId, userId: { in: userIds } },
          select: { id: true, userId: true, status: true, departmentId: true },
        })
      : [];
    const staffIds = staffRecords.map((staff) => staff.id);
    const [staffAssignments, divisionMemberships] = staffIds.length || userIds.length
      ? await Promise.all([
          staffIds.length
            ? db.staffDivisionAssignment.findMany({
                where: { institutionId, staffId: { in: staffIds }, status: "ACTIVE" },
                select: { staffId: true, divisionId: true },
              })
            : Promise.resolve([]),
          userIds.length
            ? db.divisionMembership.findMany({
                where: { institutionId, userId: { in: userIds }, status: "ACTIVE" },
                select: { userId: true, divisionId: true },
              })
            : Promise.resolve([]),
        ])
      : [[], []];

    const staffByUserId = new Map(staffRecords.map((staff) => [staff.userId, staff]));
    const staffAssignmentsById = new Map<string, string[]>();
    for (const assignment of staffAssignments) {
      const current = staffAssignmentsById.get(assignment.staffId) || [];
      current.push(assignment.divisionId);
      staffAssignmentsById.set(assignment.staffId, current);
    }
    const membershipsByUserId = new Map<string, string[]>();
    for (const membership of divisionMemberships) {
      const current = membershipsByUserId.get(membership.userId) || [];
      current.push(membership.divisionId);
      membershipsByUserId.set(membership.userId, current);
    }

    const data = activeTeachers.flatMap((teacher) => {
      const user = activeUsersById.get(teacher.userId);
      if (!user) return [];
      const staff = staffByUserId.get(teacher.userId);
      const division = resolveFacultyDivision(
        {
          teacherDepartment: teacher.department,
          staffDepartmentId: staff?.departmentId,
          staffDivisionIds: staff ? staffAssignmentsById.get(staff.id) || [] : [],
          userDivisionIds: membershipsByUserId.get(teacher.userId) || [],
        },
        departments,
        divisionId,
        context.isInstitutionWideAdmin
      );
      if (!division.include) return [];

      return [{
        id: teacher.id,
        userId: user.id,
        employeeId: teacher.employeeId,
        fullName: user.fullName?.trim() || user.name?.trim() || teacher.employeeId,
        departmentName: division.departmentName,
        designation: teacher.designation,
        status: staff?.status === "ON_LEAVE" ? "On Leave" : "Active",
        divisionLinked: division.divisionLinked,
      }];
    });

    return NextResponse.json(
      {
        success: true,
        data,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    if (isInternalDatabaseError(error)) {
      return databaseUnavailableResponse();
    }
    return handleAdminApiError(error);
  }
}
