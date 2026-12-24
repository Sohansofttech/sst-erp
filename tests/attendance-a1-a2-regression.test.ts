import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import db from "../lib/db";
import { AUTH_COOKIE_NAME, computePasswordSignature, signToken } from "../lib/auth/jwt";
import { GET as getAttendance, POST as postAttendance } from "../app/api/admin/attendance/route";
import { summarizeDailyStudentAttendanceHeadcount } from "../lib/services/attendance-calculator";
import { getAttendanceRecords } from "../lib/services/institution-admin.service";
import { mapDbStudentToItem } from "../lib/student/student-item-mapper";

async function seedAttendanceTenant(tag: string) {
  const institutionId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const platformUserId = crypto.randomUUID();
  const roleId = crypto.randomUUID();
  const subscriptionId = crypto.randomUUID();
  const divisionAId = crypto.randomUUID();
  const divisionBId = crypto.randomUUID();
  const ayId = crypto.randomUUID();
  const deptId = crypto.randomUUID();
  const courseId = crypto.randomUUID();
  const classAId = crypto.randomUUID();
  const classBId = crypto.randomUUID();
  const sectionAId = crypto.randomUUID();
  const subjectId = crypto.randomUUID();
  const student1Id = crypto.randomUUID();
  const student2Id = crypto.randomUUID();
  const enrollment1Id = crypto.randomUUID();
  const enrollment2Id = crypto.randomUUID();
  const suffix = `${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const email = `att.admin.${suffix.toLowerCase()}@synth.local`;
  const passwordHash = `$2b$10$${crypto.randomBytes(24).toString("hex").slice(0, 53)}`;
  let createdPlanId: string | null = null;

  const cleanup = async () => {
    await db.auditLog.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.attendanceRecord.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.enrollment.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.subject.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.student.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.section.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.class.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.course.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.department.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.academicYear.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.institutionDivision.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.membershipRole.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.institutionMembership.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.role.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.institutionSubscription.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.user.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.platformUser.deleteMany({ where: { id: platformUserId } }).catch(() => {});
    await db.platformInstitution.deleteMany({ where: { id: institutionId } }).catch(() => {});
    await db.institution.deleteMany({ where: { id: institutionId } }).catch(() => {});
    if (createdPlanId) {
      await db.subscriptionPlan.deleteMany({ where: { id: createdPlanId } }).catch(() => {});
    }
  };

  try {
    const code = `ATT${tag}${Date.now().toString().slice(-4)}${Math.floor(Math.random() * 10)}`;
    await db.institution.create({
      data: { id: institutionId, name: `Synth Att ${tag}`, code, type: "SCHOOL", status: "ACTIVE" },
    });
    await db.platformInstitution.create({
      data: {
        id: institutionId,
        name: `Synth Att ${tag}`,
        code,
        slug: `synth-att-${suffix.toLowerCase()}`,
        type: "SCHOOL",
        status: "ACTIVE",
      },
    });
    let plan = await db.subscriptionPlan.findFirst({ select: { id: true } });
    if (!plan) {
      createdPlanId = crypto.randomUUID();
      plan = await db.subscriptionPlan.create({
        data: { id: createdPlanId, code: `ATT-PLAN-${suffix}`, name: "Plan", price: 0 },
        select: { id: true },
      });
    }
    await db.institutionSubscription.create({
      data: {
        id: subscriptionId,
        institutionId,
        planId: plan.id,
        status: "ACTIVE",
        startsAt: new Date(Date.now() - 86400000),
        endsAt: new Date(Date.now() + 365 * 86400000),
      },
    });

    await db.institutionDivision.createMany({
      data: [
        { id: divisionAId, institutionId, name: "School", code: "SCH", slug: `sch-${suffix.toLowerCase()}`, type: "SCHOOL", status: "ACTIVE", isDefault: true },
        { id: divisionBId, institutionId, name: "HSE", code: "HSE", slug: `hse-${suffix.toLowerCase()}`, type: "HIGHER_SECONDARY", status: "ACTIVE", isDefault: false },
      ],
    });
    await db.academicYear.create({
      data: {
        id: ayId,
        institutionId,
        name: "2026-27",
        startDate: new Date("2026-04-01"),
        endDate: new Date("2027-03-31"),
        isCurrent: true,
        status: "ACTIVE",
      },
    });
    await db.department.create({
      data: { id: deptId, institutionId, divisionId: divisionAId, name: "General", code: `DEP-${tag}` },
    });
    await db.course.create({
      data: { id: courseId, institutionId, divisionId: divisionAId, departmentId: deptId, name: "Primary", code: `CRS-${tag}` },
    });
    await db.class.createMany({
      data: [
        { id: classAId, institutionId, divisionId: divisionAId, academicYearId: ayId, courseId, name: "Class 5", code: `CLS5-${tag}`, semester: 1 },
        { id: classBId, institutionId, divisionId: divisionBId, academicYearId: ayId, courseId, name: "Grade 11", code: `GR11-${tag}`, semester: 2 },
      ],
    });
    await db.section.create({
      data: { id: sectionAId, institutionId, classId: classAId, name: "A" },
    });
    await db.subject.create({
      data: { id: subjectId, institutionId, courseId, departmentId: deptId, name: "Mathematics", code: `MTH-${tag}`, semester: 1, credits: 4 },
    });

    await db.student.createMany({
      data: [
        {
          id: student1Id,
          institutionId,
          studentUniqueId: `ST1-${suffix}`,
          rollNumber: "101",
          admissionNumber: `AD1-${suffix}`,
          firstName: "Meera",
          lastName: "Rao",
          fullName: "Meera Rao",
          status: "ACTIVE",
          currentDivisionId: divisionAId,
          currentAcademicYearId: ayId,
          currentCourseId: courseId,
          currentClassId: classAId,
          currentSectionId: sectionAId,
        },
        {
          id: student2Id,
          institutionId,
          studentUniqueId: `ST2-${suffix}`,
          rollNumber: "102",
          admissionNumber: `AD2-${suffix}`,
          firstName: "Kabir",
          lastName: "Nair",
          fullName: "Kabir Nair",
          status: "ACTIVE",
          currentDivisionId: divisionBId,
          currentAcademicYearId: ayId,
          currentCourseId: courseId,
          currentClassId: classBId,
        },
      ],
    });

    await db.enrollment.createMany({
      data: [
        { id: enrollment1Id, institutionId, divisionId: divisionAId, studentId: student1Id, classId: classAId, academicYearId: ayId, courseId, semester: 1, status: "ACTIVE" },
        { id: enrollment2Id, institutionId, divisionId: divisionBId, studentId: student2Id, classId: classBId, academicYearId: ayId, courseId, semester: 2, status: "ACTIVE" },
      ],
    });

    await db.user.create({
      data: { id: userId, institutionId, email, passwordHash, fullName: `Admin ${tag}`, role: "ADMIN", isActive: true, status: "ACTIVE" },
    });
    await db.platformUser.create({
      data: { id: platformUserId, email, name: `Admin ${tag}`, status: "ACTIVE" },
    });
    await db.role.create({
      data: { id: roleId, institutionId, name: "Institution Admin", code: "INSTITUTION_ADMIN" },
    });
    const membership = await db.institutionMembership.create({
      data: { institutionId, userId: platformUserId, status: "ACTIVE" },
    });
    await db.membershipRole.create({
      data: { institutionId, membershipId: membership.id, roleId },
    });

    const token = await signToken({
      id: userId,
      userId,
      email,
      name: `Admin ${tag}`,
      role: "ADMIN",
      institutionId,
      passwordSig: computePasswordSignature(passwordHash),
    } as any);

    const headers = {
      Authorization: `Bearer ${token}`,
      cookie: `${AUTH_COOKIE_NAME}=${token}`,
    };

    return {
      institutionId,
      divisionAId,
      divisionBId,
      ayId,
      courseId,
      classAId,
      classBId,
      sectionAId,
      subjectId,
      student1Id,
      student2Id,
      enrollment1Id,
      enrollment2Id,
      headers,
      cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

test("A-1 headcount calculator & student divisionId mapper: multi-period sessions never exceed unique student count", () => {
  const headcount = summarizeDailyStudentAttendanceHeadcount([
    { studentId: "stu-1", subjectId: "sub-math", date: "2026-09-10", status: "PRESENT" },
    { studentId: "stu-1", subjectId: "sub-sci", date: "2026-09-10", status: "PRESENT" },
    { studentId: "stu-1", subjectId: "sub-eng", date: "2026-09-10", status: "LATE" },
    { studentId: "stu-2", subjectId: "sub-math", date: "2026-09-10", status: "LATE" },
    { studentId: "stu-2", subjectId: "sub-sci", date: "2026-09-10", status: "LATE" },
    { studentId: "stu-3", subjectId: "sub-math", date: "2026-09-10", status: "ABSENT" },
  ]);

  assert.equal(headcount.uniqueStudentCount, 3);
  assert.equal(headcount.sessionCount, 6);
  assert.equal(headcount.present, 1);
  assert.equal(headcount.late, 1);
  assert.equal(headcount.absent, 1);
  assert.equal(headcount.present + headcount.absent + headcount.late + headcount.onLeave, 3);

  const zeroHeadcount = summarizeDailyStudentAttendanceHeadcount([]);
  assert.equal(zeroHeadcount.uniqueStudentCount, 0);
  assert.equal(zeroHeadcount.sessionCount, 0);

  const mappedStudent = mapDbStudentToItem({
    id: "stu-x",
    currentDivisionId: "div-xyz",
    currentClassId: "cls-1",
    status: "ACTIVE",
  });
  assert.equal(mappedStudent.divisionId, "div-xyz");

  const pageSrc = fs.readFileSync(
    path.join(process.cwd(), "app/admin/attendance/page.tsx"),
    "utf8"
  );
  assert.match(pageSrc, /params\.set\("academicYearId"/);
  assert.match(pageSrc, /params\.set\("classId"/);
  assert.match(pageSrc, /params\.set\("date"/);
  assert.match(pageSrc, /dashboardDateMode === "ALL"/);
  assert.match(pageSrc, /Proxy \/ Correction Register/);
});

test("A-1 + A-2 PGlite integration: classId & divisionId filtering, zero attendance, proxy validation, and teacher lock enforcement", async () => {
  const tenant = await seedAttendanceTenant("AT");
  const otherTenant = await seedAttendanceTenant("AX");

  try {
    const todayDate = new Date("2026-09-15T00:00:00.000Z");

    // Seed multi-period attendance records for student1 (Class A / Division A) & student2 (Class B / Division B)
    await db.attendanceRecord.createMany({
      data: [
        {
          institutionId: tenant.institutionId,
          studentId: tenant.student1Id,
          enrollmentId: tenant.enrollment1Id,
          subjectId: tenant.subjectId,
          date: todayDate,
          status: "PRESENT",
        },
        {
          institutionId: tenant.institutionId,
          studentId: tenant.student2Id,
          enrollmentId: tenant.enrollment2Id,
          subjectId: tenant.subjectId,
          date: todayDate,
          status: "ABSENT",
        },
      ],
    });

    // classAId filter returns only student1, never conflating classId with courseId
    const classARecords = await getAttendanceRecords(tenant.institutionId, {
      classId: tenant.classAId,
      divisionId: tenant.divisionAId,
      academicYearId: tenant.ayId,
      date: todayDate,
    });
    assert.equal(classARecords.length, 1);
    assert.equal(classARecords[0].studentId, tenant.student1Id);

    // Zero attendance date returns empty list + 0 sessionCount
    const emptyRes = await getAttendance(
      new NextRequest(
        new URL("http://localhost:3000/api/admin/attendance?date=2026-09-20"),
        { headers: tenant.headers }
      )
    );
    const emptyJson = await emptyRes.json();
    assert.equal(emptyRes.status, 200);
    assert.equal(emptyJson.data.length, 0);
    assert.equal(emptyJson.dailyHeadcount.sessionCount, 0);

    // A-2: Batch proxy marking without reason returns 400
    const noReasonRes = await postAttendance(
      new NextRequest(new URL("http://localhost:3000/api/admin/attendance"), {
        method: "POST",
        headers: { ...tenant.headers, "content-type": "application/json" },
        body: JSON.stringify({
          subjectId: tenant.subjectId,
          date: "2026-09-16",
          records: [{ studentId: tenant.student1Id, status: "PRESENT" }],
        }),
      })
    );
    assert.equal(noReasonRes.status, 400);

    // A-2: Batch proxy marking without subjectId returns 400
    const noSubjectRes = await postAttendance(
      new NextRequest(new URL("http://localhost:3000/api/admin/attendance"), {
        method: "POST",
        headers: { ...tenant.headers, "content-type": "application/json" },
        body: JSON.stringify({
          reason: "Principal proxy coverage",
          date: "2026-09-16",
          records: [{ studentId: tenant.student1Id, status: "PRESENT" }],
        }),
      })
    );
    assert.equal(noSubjectRes.status, 400);

    // A-2: Cross-institution subjectId rejected with 400
    const crossSubRes = await postAttendance(
      new NextRequest(new URL("http://localhost:3000/api/admin/attendance"), {
        method: "POST",
        headers: { ...tenant.headers, "content-type": "application/json" },
        body: JSON.stringify({
          subjectId: otherTenant.subjectId,
          reason: "Cross tenant spoof test",
          date: "2026-09-16",
          records: [{ studentId: tenant.student1Id, status: "PRESENT" }],
        }),
      })
    );
    assert.equal(crossSubRes.status, 400);

    // A-2: Valid proxy marking succeeds and logs audit record
    const okProxyRes = await postAttendance(
      new NextRequest(new URL("http://localhost:3000/api/admin/attendance"), {
        method: "POST",
        headers: { ...tenant.headers, "content-type": "application/json" },
        body: JSON.stringify({
          subjectId: tenant.subjectId,
          session: "Morning",
          reason: "Assigned teacher on medical leave",
          classId: tenant.classAId,
          sectionId: tenant.sectionAId,
          date: "2026-09-16",
          records: [
            {
              studentId: tenant.student1Id,
              sectionId: tenant.sectionAId,
              status: "PRESENT",
            },
          ],
        }),
      })
    );
    assert.equal(okProxyRes.status, 200);
    const proxyAudit = await db.auditLog.findFirst({
      where: { institutionId: tenant.institutionId, action: "ATTENDANCE_PROXY_MARKED" },
    });
    assert.ok(proxyAudit, "ATTENDANCE_PROXY_MARKED audit log must exist");

    // A-2: Preserve teacher attendance lock on 2026-09-18
    await db.auditLog.create({
      data: {
        institutionId: tenant.institutionId,
        action: "LOCK_ATTENDANCE_SESSION",
        entityType: "ATTENDANCE_SESSION",
        entityId: `att-${tenant.sectionAId}-20260918`,
        newValuesJson: JSON.stringify({
          status: "locked",
          date: "2026-09-18",
          subjectId: tenant.subjectId,
        }),
      },
    });
    const lockedRes = await postAttendance(
      new NextRequest(new URL("http://localhost:3000/api/admin/attendance"), {
        method: "POST",
        headers: { ...tenant.headers, "content-type": "application/json" },
        body: JSON.stringify({
          subjectId: tenant.subjectId,
          reason: "Attempting overwrite of locked session",
          date: "2026-09-18",
          records: [{ studentId: tenant.student1Id, status: "ABSENT" }],
        }),
      })
    );
    assert.equal(lockedRes.status, 409, "Locked teacher attendance session must be protected");
  } finally {
    await tenant.cleanup();
    await otherTenant.cleanup();
  }
});
