import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import db from "../lib/db";
import { AUTH_COOKIE_NAME, computePasswordSignature, signToken } from "../lib/auth/jwt";
import { GET as getPublicVerify } from "../app/api/public/certificates/verify/route";
import {
  GET as getStudentCertificates,
  POST as postStudentCertificate,
} from "../app/api/student/certificates/route";
import {
  GET as getTeacherCertificates,
  POST as postTeacherCertificate,
} from "../app/api/teacher/certificates/route";
import { PUT as putAdminCertificates } from "../app/api/admin/certificates/route";
import { resetPublicVerifyRateLimitForTests } from "../lib/security/public-verify-rate-limit";

async function seedCertPortalTenant(tag: string, instType: "SCHOOL" | "COLLEGE" | "ACADEMY") {
  const institutionId = crypto.randomUUID();
  const adminUserId = crypto.randomUUID();
  const adminPlatformId = crypto.randomUUID();
  const adminRoleId = crypto.randomUUID();
  const teacherUserId = crypto.randomUUID();
  const teacherId = crypto.randomUUID();
  const student1UserId = crypto.randomUUID();
  const student1Id = crypto.randomUUID();
  const student2Id = crypto.randomUUID();
  const templateId = crypto.randomUUID();
  const subscriptionId = crypto.randomUUID();
  const suffix = `${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const adminEmail = `cert.admin.${suffix.toLowerCase()}@synth.local`;
  const teacherEmail = `cert.teacher.${suffix.toLowerCase()}@synth.local`;
  const studentEmail = `cert.student.${suffix.toLowerCase()}@synth.local`;
  const passwordHash = `$2b$10$${crypto.randomBytes(24).toString("hex").slice(0, 53)}`;
  let createdPlanId: string | null = null;

  const cleanup = async () => {
    await db.auditLog.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.approvalRequest.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.certificateAuditLog.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.issuedCertificate.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.certificateApplication.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.certificateNumberConfig.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.certificateTemplate.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.mentoringRecord.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.teacher.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.student.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.membershipRole.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.institutionMembership.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.role.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.institutionSubscription.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.user.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.platformUser.deleteMany({ where: { id: adminPlatformId } }).catch(() => {});
    await db.platformInstitution.deleteMany({ where: { id: institutionId } }).catch(() => {});
    await db.institution.deleteMany({ where: { id: institutionId } }).catch(() => {});
    if (createdPlanId) {
      await db.subscriptionPlan.deleteMany({ where: { id: createdPlanId } }).catch(() => {});
    }
  };

  try {
    const code = `CP${tag}${Date.now().toString().slice(-4)}${Math.floor(Math.random() * 10)}`;
    await db.institution.create({
      data: { id: institutionId, name: `Synth ${instType} ${tag}`, code, type: instType, status: "ACTIVE" },
    });
    await db.platformInstitution.create({
      data: {
        id: institutionId,
        name: `Synth ${instType} ${tag}`,
        code,
        slug: `synth-cp-${suffix.toLowerCase()}`,
        type: instType,
        status: "ACTIVE",
      },
    });
    let plan = await db.subscriptionPlan.findFirst({ select: { id: true } });
    if (!plan) {
      createdPlanId = crypto.randomUUID();
      plan = await db.subscriptionPlan.create({
        data: { id: createdPlanId, code: `CP-PLAN-${suffix}`, name: "Plan", price: 0 },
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

    await db.user.createMany({
      data: [
        { id: adminUserId, institutionId, email: adminEmail, passwordHash, fullName: `Admin ${tag}`, role: "ADMIN", isActive: true, status: "ACTIVE" },
        { id: teacherUserId, institutionId, email: teacherEmail, passwordHash, fullName: `Prof ${tag}`, role: "TEACHER", isActive: true, status: "ACTIVE" },
        { id: student1UserId, institutionId, email: studentEmail, passwordHash, fullName: `Student ${tag}`, role: "STUDENT", isActive: true, status: "ACTIVE" },
      ],
    });

    await db.platformUser.create({
      data: { id: adminPlatformId, email: adminEmail, name: `Admin ${tag}`, status: "ACTIVE" },
    });
    await db.role.create({
      data: { id: adminRoleId, institutionId, name: "Institution Admin", code: "INSTITUTION_ADMIN" },
    });
    const m = await db.institutionMembership.create({
      data: { institutionId, userId: adminPlatformId, status: "ACTIVE" },
    });
    await db.membershipRole.create({
      data: { institutionId, membershipId: m.id, roleId: adminRoleId },
    });

    await db.teacher.create({
      data: {
        id: teacherId,
        institutionId,
        userId: teacherUserId,
        employeeId: `EMP-${suffix}`,
        department: "Science",
        designation: "Senior Lecturer",
      },
    });

    await db.student.createMany({
      data: [
        {
          id: student1Id,
          institutionId,
          userId: student1UserId,
          studentUniqueId: `ST1-${suffix}`,
          rollNumber: `R1-${tag}`,
          admissionNumber: `ADM1-${suffix}`,
          firstName: "Diya",
          lastName: tag,
          fullName: `Diya ${tag}`,
          email: studentEmail,
          phone: "9999990001",
          status: "ACTIVE",
        },
        {
          id: student2Id,
          institutionId,
          studentUniqueId: `ST2-${suffix}`,
          rollNumber: `R2-${tag}`,
          admissionNumber: `ADM2-${suffix}`,
          firstName: "Rohan",
          lastName: tag,
          fullName: `Rohan ${tag}`,
          status: "ACTIVE",
        },
      ],
    });

    // Teacher mentors student1 ONLY (student2 is unmentored/untaught)
    await db.mentoringRecord.create({
      data: {
        institutionId,
        mentorTeacherId: teacherId,
        studentId: student1Id,
        sessionDate: new Date(),
        topicsDiscussed: "Mentor Check",
      },
    });

    await db.certificateTemplate.create({
      data: {
        id: templateId,
        institutionId,
        name: "Bonafide Certificate",
        code: `BON-${tag}`,
        type: "BONAFIDE",
        templateBody: "This certifies {studentName}.",
        isActive: true,
      },
    });

    const passwordSig = computePasswordSignature(passwordHash);
    const adminToken = await signToken({
      id: adminUserId,
      userId: adminUserId,
      email: adminEmail,
      name: `Admin ${tag}`,
      role: "ADMIN",
      institutionId,
      passwordSig,
    } as any);
    const teacherToken = await signToken({
      id: teacherUserId,
      userId: teacherUserId,
      email: teacherEmail,
      name: `Prof ${tag}`,
      role: "TEACHER",
      institutionId,
      passwordSig,
    } as any);
    const studentToken = await signToken({
      id: student1UserId,
      userId: student1UserId,
      email: studentEmail,
      name: `Student ${tag}`,
      role: "STUDENT",
      studentId: student1Id,
      institutionId,
      passwordSig,
    } as any);

    return {
      institutionId,
      adminUserId,
      templateId,
      student1Id,
      student2Id,
      adminHeaders: { Authorization: `Bearer ${adminToken}`, cookie: `${AUTH_COOKIE_NAME}=${adminToken}` },
      teacherHeaders: { Authorization: `Bearer ${teacherToken}`, cookie: `${AUTH_COOKIE_NAME}=${teacherToken}` },
      studentHeaders: { Authorization: `Bearer ${studentToken}`, cookie: `${AUTH_COOKIE_NAME}=${studentToken}` },
      cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

test("Wave 3 static & UI checks: H-1 Hostel stats, E-UX Examination Schedule Paper, and C-3 Part 1 Admin Verify Registry", () => {
  const hostelSrc = fs.readFileSync(
    path.join(process.cwd(), "app/admin/hostel/InstitutionHostelManagementContent.tsx"),
    "utf8"
  );
  assert.match(hostelSrc, /label="Total Beds"/);
  assert.match(hostelSrc, /label="Vacant Beds"/);
  assert.match(hostelSrc, /label="Occupancy Rate"/);
  assert.match(hostelSrc, /label="Pending Maintenance"/);
  assert.doesNotMatch(hostelSrc, /<ReportValue label="Buildings"/);

  const examSrc = fs.readFileSync(
    path.join(process.cwd(), "app/admin/examinations/page.tsx"),
    "utf8"
  );
  assert.match(examSrc, /openCreateSlotModal\(exam\)/);
  assert.match(examSrc, /Schedule Paper/);
  assert.match(examSrc, /\$\{selectedExam\.name\} \(\$\{selectedExam\.code\}\)/);
  assert.match(examSrc, /\{exam\.slots\.length\} Papers/);

  const certAdminSrc = fs.readFileSync(
    path.join(process.cwd(), "app/admin/certificates/page.tsx"),
    "utf8"
  );
  assert.doesNotMatch(certAdminSrc, /verifyResult\?\.found/);
  assert.match(certAdminSrc, /verifyResult\?\.verified/);
  assert.match(certAdminSrc, /verifiedCert\.studentRoll/);
  assert.match(certAdminSrc, /Walk-in \/ Admin-Assisted Request/);
  assert.match(certAdminSrc, /href="\/verify"/);
});

test("C-3 Part 2 & C-4 PGlite integration: public verification, student requests across institution types, and teacher workflows", async () => {
  resetPublicVerifyRateLimitForTests();
  const schoolTenant = await seedCertPortalTenant("SCH", "SCHOOL");
  const collegeTenant = await seedCertPortalTenant("COL", "COLLEGE");
  const academyTenant = await seedCertPortalTenant("ACD", "ACADEMY");

  try {
    // 1. C-3 Part 2: Public Verification (/api/public/certificates/verify)
    const activeCertNo = `PUB-ACT-${Date.now()}`;
    const activeVerCode = `VER-ACT-${Date.now()}`;
    const revokedCertNo = `PUB-REV-${Date.now()}`;

    await db.issuedCertificate.createMany({
      data: [
        {
          institutionId: collegeTenant.institutionId,
          templateId: collegeTenant.templateId,
          studentId: collegeTenant.student1Id,
          certificateType: "BONAFIDE",
          certificateNumber: activeCertNo,
          verificationCode: activeVerCode,
          title: "Bonafide Certificate",
          contentSnapshot: JSON.stringify({ studentName: "Diya COL" }),
          issuedByUserId: collegeTenant.adminUserId,
          status: "ACTIVE",
          isRevoked: false,
        },
        {
          institutionId: collegeTenant.institutionId,
          templateId: collegeTenant.templateId,
          studentId: collegeTenant.student1Id,
          certificateType: "BONAFIDE",
          certificateNumber: revokedCertNo,
          verificationCode: `VER-REV-${Date.now()}`,
          title: "Bonafide Certificate",
          contentSnapshot: JSON.stringify({ studentName: "Diya COL" }),
          issuedByUserId: collegeTenant.adminUserId,
          status: "REVOKED",
          isRevoked: true,
          revocationReason: "Confidential internal disciplinary reason",
        },
      ],
    });

    const pubValidRes = await getPublicVerify(
      new NextRequest(`http://localhost/api/public/certificates/verify?query=${activeCertNo}`, {
        headers: { "x-forwarded-for": "203.0.113.10" },
      })
    );
    const pubValidJson = await pubValidRes.json();
    assert.equal(pubValidRes.status, 200);
    assert.equal(pubValidJson.verified, true);
    assert.match(pubValidRes.headers.get("cache-control") || "", /no-store/i);
    assert.equal(pubValidJson.data.certificate.certificateNumber, activeCertNo);
    assert.equal(pubValidJson.data.certificate.studentId, undefined, "Public verify must not leak studentId");
    assert.equal(pubValidJson.data.certificate.studentRoll, undefined, "Public verify must not leak rollNumber");

    const pubCodeRes = await getPublicVerify(
      new NextRequest(`http://localhost/api/public/certificates/verify?code=${activeVerCode}`, {
        headers: { "x-forwarded-for": "203.0.113.10" },
      })
    );
    assert.equal(pubCodeRes.status, 200);

    const pubRevokedRes = await getPublicVerify(
      new NextRequest(`http://localhost/api/public/certificates/verify?query=${revokedCertNo}`, {
        headers: { "x-forwarded-for": "203.0.113.10" },
      })
    );
    const pubRevokedJson = await pubRevokedRes.json();
    assert.equal(pubRevokedRes.status, 200);
    assert.equal(pubRevokedJson.verified, false);
    assert.equal(pubRevokedJson.data.certificate.isRevoked, true);
    assert.equal(
      pubRevokedJson.data.certificate.revocationReason,
      undefined,
      "Public verify must never leak internal revocationReason"
    );

    const pubNotFoundRes = await getPublicVerify(
      new NextRequest("http://localhost/api/public/certificates/verify?query=R1-COL", {
        headers: { "x-forwarded-for": "203.0.113.10" },
      })
    );
    assert.equal(pubNotFoundRes.status, 404, "Roll number search must not resolve on public verify");

    // Rate limiting check (31st request from isolated IP should return 429)
    for (let i = 0; i < 30; i += 1) {
      await getPublicVerify(
        new NextRequest(`http://localhost/api/public/certificates/verify?query=${activeCertNo}`, {
          headers: { "x-forwarded-for": "198.51.100.77" },
        })
      );
    }
    const rateLimitedRes = await getPublicVerify(
      new NextRequest(`http://localhost/api/public/certificates/verify?query=${activeCertNo}`, {
        headers: { "x-forwarded-for": "198.51.100.77" },
      })
    );
    assert.equal(rateLimitedRes.status, 429);
    assert.ok(rateLimitedRes.headers.get("retry-after"));

    // 2. C-4 Student Certificate Requests work for SCHOOL, COLLEGE, and ACADEMY
    for (const [label, tenant] of [
      ["SCHOOL", schoolTenant],
      ["COLLEGE", collegeTenant],
      ["ACADEMY", academyTenant],
    ] as const) {
      const getRes = await getStudentCertificates(
        new NextRequest("http://localhost:3000/api/student/certificates", {
          headers: tenant.studentHeaders,
        })
      );
      assert.equal(getRes.status, 200, `${label} student must load certificates`);

      const postRes = await postStudentCertificate(
        new NextRequest("http://localhost:3000/api/student/certificates", {
          method: "POST",
          headers: { ...tenant.studentHeaders, "content-type": "application/json" },
          body: JSON.stringify({
            templateId: tenant.templateId,
            purpose: `${label} education verification`,
          }),
        })
      );
      assert.equal(postRes.status, 200, `${label} student must submit certificate application`);
    }

    // 3. C-4 Teacher Portal Certificate Requests (mentored student vs unmentored student + self-service)
    const teacherGetRes = await getTeacherCertificates(
      new NextRequest("http://localhost:3000/api/teacher/certificates", {
        headers: collegeTenant.teacherHeaders,
      })
    );
    const teacherGetJson = await teacherGetRes.json();
    assert.equal(teacherGetRes.status, 200);
    assert.equal(teacherGetJson.data.students.length, 1);
    assert.equal(teacherGetJson.data.students[0].id, collegeTenant.student1Id);

    const teacherDeniedStudentRes = await postTeacherCertificate(
      new NextRequest("http://localhost:3000/api/teacher/certificates", {
        method: "POST",
        headers: { ...collegeTenant.teacherHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          mode: "STUDENT_REQUEST",
          studentId: collegeTenant.student2Id,
          templateId: collegeTenant.templateId,
          purpose: "Unauthorized request for untaught student",
        }),
      })
    );
    assert.equal(teacherDeniedStudentRes.status, 403);

    const teacherSelfRes = await postTeacherCertificate(
      new NextRequest("http://localhost:3000/api/teacher/certificates", {
        method: "POST",
        headers: { ...collegeTenant.teacherHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          mode: "SELF_SERVICE",
          certificateType: "EXPERIENCE",
          purpose: "PhD external examiner credential",
        }),
      })
    );
    const teacherSelfJson = await teacherSelfRes.json();
    assert.equal(teacherSelfRes.status, 200);
    const serviceReqId = teacherSelfJson.data.id;

    // Cross-institution admin cannot approve collegeTenant's teacher request
    const crossApproveRes = await putAdminCertificates(
      new NextRequest("http://localhost:3000/api/admin/certificates", {
        method: "PUT",
        headers: { ...schoolTenant.adminHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          type: "TEACHER_REQUEST",
          requestId: serviceReqId,
          status: "APPROVED",
        }),
      })
    );
    assert.equal(crossApproveRes.status, 404);

    // Owning institution admin approves teacher self-service request
    const adminApproveRes = await putAdminCertificates(
      new NextRequest("http://localhost:3000/api/admin/certificates", {
        method: "PUT",
        headers: { ...collegeTenant.adminHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          type: "TEACHER_REQUEST",
          requestId: serviceReqId,
          status: "APPROVED",
          adminRemarks: "Verified and cleared",
        }),
      })
    );
    assert.equal(adminApproveRes.status, 200);
  } finally {
    resetPublicVerifyRateLimitForTests();
    await schoolTenant.cleanup();
    await collegeTenant.cleanup();
    await academyTenant.cleanup();
  }
});
