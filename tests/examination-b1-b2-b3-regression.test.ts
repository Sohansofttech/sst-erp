import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";
import db from "../lib/db";
import { AUTH_COOKIE_NAME, computePasswordSignature, signToken } from "../lib/auth/jwt";
import {
  GET as getExaminationsRoute,
  POST as postExaminationsRoute,
  PUT as putExaminationsRoute,
  DELETE as deleteExaminationsRoute,
} from "../app/api/admin/examinations/route";
import { getExaminations } from "../lib/services/examination.service";
import { detectExamSlotConflicts, countSlotsWithConflicts } from "../lib/examinations/conflicts";

async function makeSignedAdminRequest(
  sessionPayload: {
    id: string;
    userId: string;
    email: string;
    name: string;
    role: string;
    institutionId: string;
    passwordSig: string;
  },
  url: string,
  options: { method?: string; body?: unknown } = {}
) {
  const token = await signToken(sessionPayload as any);
  const headers = new Headers();
  headers.set("Authorization", `Bearer ${token}`);
  headers.set("cookie", `${AUTH_COOKIE_NAME}=${token}`);
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return new NextRequest(new URL(url, "http://localhost:3000"), {
    method: options.method || (options.body !== undefined ? "POST" : "GET"),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

async function seedSyntheticExamTenant(tag: string) {
  const institutionId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const platformUserId = crypto.randomUUID();
  const roleId = crypto.randomUUID();
  const subscriptionId = crypto.randomUUID();
  const academicYearId = crypto.randomUUID();
  const departmentId = crypto.randomUUID();
  const courseIdA = crypto.randomUUID();
  const courseIdB = crypto.randomUUID();
  const subjectIdA1 = crypto.randomUUID();
  const subjectIdA2 = crypto.randomUUID();
  const subjectIdB1 = crypto.randomUUID();
  const hallId1 = crypto.randomUUID();
  const hallId2 = crypto.randomUUID();
  const staffId1 = crypto.randomUUID();
  const staffId2 = crypto.randomUUID();

  const suffix = `${tag}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const code = `EX${tag}${Date.now().toString().slice(-4)}${Math.floor(Math.random() * 10)}`;
  const email = `exam.test.${suffix.toLowerCase()}@synth.local`;
  const passwordHash = `$2b$10$${crypto.randomBytes(24).toString("hex").slice(0, 53)}`;

  const institution = await db.institution.create({
    data: {
      id: institutionId,
      name: `Synth Exam Institute ${tag}`,
      code,
      type: "COLLEGE",
      status: "ACTIVE",
    },
  });

  let createdPlanId: string | null = null;
  const cleanup = async () => {
    await db.platformSetting
      .deleteMany({
        where: {
          OR: [
            { key: { startsWith: `exam_schedule_meta:${institutionId}:` } },
            { key: { startsWith: `exam_slot_meta:${institutionId}:` } },
          ],
        },
      })
      .catch(() => {});
    await db.examSubjectSlot
      .deleteMany({ where: { examination: { institutionId } } })
      .catch(() => {});
    await db.examination.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.examSlot
      .deleteMany({ where: { examSchedule: { institutionId } } })
      .catch(() => {});
    await db.examSchedule.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.examHall.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.staff.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.subject.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.course.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.department.deleteMany({ where: { institutionId } }).catch(() => {});
    await db.academicYear.deleteMany({ where: { institutionId } }).catch(() => {});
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
    await db.platformInstitution.create({
      data: {
        id: institutionId,
        name: institution.name,
        code,
        slug: `synth-exam-${suffix.toLowerCase()}`,
        type: "COLLEGE",
        status: "ACTIVE",
      },
    });

    let plan = await db.subscriptionPlan.findFirst({ select: { id: true } });
    if (!plan) {
      createdPlanId = crypto.randomUUID();
      plan = await db.subscriptionPlan.create({
        data: {
          id: createdPlanId,
          code: `EX-PLAN-${suffix}`,
          name: `Exam Test Plan ${suffix}`,
          price: 0,
        },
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

    const user = await db.user.create({
      data: {
        id: userId,
        institution: { connect: { id: institutionId } },
        email,
        passwordHash,
        fullName: `Exam Admin ${tag}`,
        role: "ADMIN",
        isActive: true,
        status: "ACTIVE",
      },
    });

    await db.platformUser.create({
      data: {
        id: platformUserId,
        email,
        name: `Exam Admin ${tag}`,
        status: "ACTIVE",
      },
    });

    await db.role.create({
      data: {
        id: roleId,
        institutionId,
        name: "Institution Admin",
        code: "INSTITUTION_ADMIN",
      },
    });

    const membership = await db.institutionMembership.create({
      data: {
        institutionId,
        userId: platformUserId,
        status: "ACTIVE",
      },
    });

    await db.membershipRole.create({
      data: {
        institutionId,
        membershipId: membership.id,
        roleId,
      },
    });

    await db.academicYear.create({
      data: {
        id: academicYearId,
        institutionId,
        name: `AY 2026-27 (${tag})`,
        startDate: new Date("2026-06-01T00:00:00.000Z"),
        endDate: new Date("2027-05-31T00:00:00.000Z"),
        status: "ACTIVE",
        isCurrent: true,
      },
    });

    await db.department.create({
      data: {
        id: departmentId,
        institutionId,
        code: `DEPT-${tag}`,
        name: `Engineering ${tag}`,
        status: "ACTIVE",
      },
    });

    await db.$executeRawUnsafe(
      `INSERT INTO courses (id, "institutionId", code, name, department, "totalSemesters", "createdAt", "updatedAt", status)
       VALUES ($1, $2, $3, $4, $5, 8, NOW(), NOW(), 'ACTIVE'),
              ($6, $2, $7, $8, $5, 8, NOW(), NOW(), 'ACTIVE')`,
      courseIdA,
      institutionId,
      `CSE-${tag}`,
      `Computer Science ${tag}`,
      `Engineering ${tag}`,
      courseIdB,
      `ECE-${tag}`,
      `Electronics ${tag}`
    );

    const subA1Code = `CS101-${tag}`;
    const subA2Code = `CS102-${tag}`;
    const subB1Code = `EC101-${tag}`;
    await db.subject.createMany({
      data: [
        {
          id: subjectIdA1,
          institutionId,
          courseId: courseIdA,
          code: subA1Code,
          name: "Algorithms",
          semester: 3,
          credits: 4,
        },
        {
          id: subjectIdA2,
          institutionId,
          courseId: courseIdA,
          code: subA2Code,
          name: "Operating Systems",
          semester: 3,
          credits: 4,
        },
        {
          id: subjectIdB1,
          institutionId,
          courseId: courseIdB,
          code: subB1Code,
          name: "Analog Circuits",
          semester: 3,
          credits: 4,
        },
      ],
    });

    await db.examHall.createMany({
      data: [
        {
          id: hallId1,
          institutionId,
          name: `Hall Alpha ${tag}`,
          code: `HA-${tag}`,
          capacity: 60,
          building: "Main Block",
          floor: "1st Floor",
        },
        {
          id: hallId2,
          institutionId,
          name: `Hall Beta ${tag}`,
          code: `HB-${tag}`,
          capacity: 45,
          building: "Science Block",
          floor: "2nd Floor",
        },
      ],
    });

    await db.staff.create({
      data: {
        id: staffId1,
        institutionId,
        staffEmployeeId: `EMP1-${tag}`,
        firstName: "Kavya",
        lastName: "Menon",
        fullName: `Prof. Kavya Menon ${tag}`,
        email: `kavya.${suffix.toLowerCase()}@synth.local`,
        phone: "9900011001",
        departmentId,
        designation: "Associate Professor",
        status: "ACTIVE",
      },
    });

    await db.staff.create({
      data: {
        id: staffId2,
        institutionId,
        staffEmployeeId: `EMP2-${tag}`,
        firstName: "Rohan",
        lastName: "Verma",
        fullName: `Prof. Rohan Verma ${tag}`,
        email: `rohan.${suffix.toLowerCase()}@synth.local`,
        phone: "9900011002",
        departmentId,
        designation: "Assistant Professor",
        status: "ACTIVE",
      },
    });

    const sessionPayload = {
      id: user.id,
      userId: user.id,
      email: user.email,
      name: user.fullName || `Exam Admin ${tag}`,
      role: "ADMIN",
      institutionId,
      passwordSig: computePasswordSignature(passwordHash),
    };

    return {
      institutionId,
      academicYearId,
      courseIdA,
      courseIdB,
      subjectIdA1,
      subjectIdA2,
      subjectIdB1,
      subA1Code,
      subA2Code,
      subB1Code,
      hallId1,
      hallName1: `Hall Alpha ${tag}`,
      hallId2,
      hallName2: `Hall Beta ${tag}`,
      staffId1,
      staffName1: `Prof. Kavya Menon ${tag}`,
      staffId2,
      staffName2: `Prof. Rohan Verma ${tag}`,
      sessionPayload,
      cleanup,
    };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

test("B1-1: Legacy exam_schedules derive unambiguous courseId only and never fabricate across empty or multi-course schedules", async () => {
  const tenant = await seedSyntheticExamTenant("B1LEGACY");
  try {
    const emptyScheduleId = crypto.randomUUID();
    const unambiguousScheduleId = crypto.randomUUID();
    const ambiguousScheduleId = crypto.randomUUID();

    await db.examSchedule.createMany({
      data: [
        {
          id: emptyScheduleId,
          institutionId: tenant.institutionId,
          academicYearId: tenant.academicYearId,
          title: "Legacy Empty Schedule",
          examType: "SEMESTER",
          semester: 5,
          startDate: new Date("2026-11-10T00:00:00.000Z"),
          endDate: new Date("2026-11-20T00:00:00.000Z"),
        },
        {
          id: unambiguousScheduleId,
          institutionId: tenant.institutionId,
          academicYearId: tenant.academicYearId,
          title: "Legacy Single-Course Schedule",
          examType: "SEMESTER",
          semester: 5,
          startDate: new Date("2026-11-10T00:00:00.000Z"),
          endDate: new Date("2026-11-20T00:00:00.000Z"),
        },
        {
          id: ambiguousScheduleId,
          institutionId: tenant.institutionId,
          academicYearId: tenant.academicYearId,
          title: "Legacy Multi-Course Schedule",
          examType: "SEMESTER",
          semester: 5,
          startDate: new Date("2026-11-10T00:00:00.000Z"),
          endDate: new Date("2026-11-20T00:00:00.000Z"),
        },
      ],
    });

    await db.examSlot.createMany({
      data: [
        {
          id: crypto.randomUUID(),
          examScheduleId: unambiguousScheduleId,
          subjectCode: tenant.subA1Code,
          subjectName: "Algorithms",
          examDate: new Date("2026-11-12T00:00:00.000Z"),
          startTime: "10:00",
          endTime: "13:00",
          roomNumber: tenant.hallName1,
        },
        {
          id: crypto.randomUUID(),
          examScheduleId: ambiguousScheduleId,
          subjectCode: tenant.subA1Code,
          subjectName: "Algorithms",
          examDate: new Date("2026-11-14T00:00:00.000Z"),
          startTime: "10:00",
          endTime: "13:00",
          roomNumber: tenant.hallName1,
        },
        {
          id: crypto.randomUUID(),
          examScheduleId: ambiguousScheduleId,
          subjectCode: tenant.subB1Code,
          subjectName: "Analog Circuits",
          examDate: new Date("2026-11-15T00:00:00.000Z"),
          startTime: "10:00",
          endTime: "13:00",
          roomNumber: tenant.hallName2,
        },
      ],
    });

    const exams = await getExaminations(tenant.institutionId);
    const byId = new Map(exams.map((ex: any) => [ex.id, ex]));

    assert.equal(byId.get(emptyScheduleId)?.courseId, "");
    assert.equal(byId.get(unambiguousScheduleId)?.courseId, tenant.courseIdA);
    assert.equal(byId.get(unambiguousScheduleId)?.course?.id, tenant.courseIdA);
    assert.equal(byId.get(ambiguousScheduleId)?.courseId, "");
  } finally {
    await tenant.cleanup();
  }
});

test("B1-2: Examinations page UI uses strict course filtering, clear empty state, real PUT/DELETE, and live conflict engine", () => {
  const pagePath = path.resolve(process.cwd(), "app/admin/examinations/page.tsx");
  const source = fs.readFileSync(pagePath, "utf8");

  assert.ok(source.includes("availableSubjectsForExam"), "Subject dropdown must filter via availableSubjectsForExam");
  assert.ok(!source.includes("availableSubjectsForExam[0] || subjects[0]"), "Must not fall back to unrelated course subjects");
  assert.ok(source.includes("No subjects available for this course or division"), "Empty-subject state must be rendered clearly");
  assert.ok(source.includes("detectExamSlotConflicts"), "UI must use shared live conflict engine");
  assert.ok(source.includes("countSlotsWithConflicts"), "Metrics must compute real conflict count");
  assert.ok(!source.includes("const triggerConflictCheck = () => {\n    return [];"), "Must remove stub triggerConflictCheck");
  assert.ok(source.includes('method: editingSlotId ? "PUT" : "POST"'), "handleSaveSlot must send PUT on edits");
  assert.ok(source.includes("?type=SLOT&id="), "handleDeleteSlot must call DELETE API for slots");
  assert.ok(source.includes('String(st.status || "").toUpperCase() === "ACTIVE"'), "Invigilator list must handle uppercase ACTIVE staff status");
});

test("B2-1/2/3 & B3: Full paper slot lifecycle (POST, PUT update without duplicate, DELETE removal, conflicts 409, and valid scheduling)", async () => {
  const tenant = await seedSyntheticExamTenant("CRUD");
  try {
    // 1. Create examination linked to courseIdA
    const createExamRes = await postExaminationsRoute(
      await makeSignedAdminRequest(tenant.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          name: "End-Term Sem 3",
          code: "EX-SEM3-2026",
          academicYearId: tenant.academicYearId,
          courseId: tenant.courseIdA,
          startDate: "2026-11-10",
          endDate: "2026-11-25",
          examType: "End-Term",
        },
      })
    );
    const createExamJson = await createExamRes.json();
    assert.equal(createExamRes.status, 200, JSON.stringify(createExamJson));
    assert.equal(createExamJson.success, true);
    const examId = createExamJson.data.id;

    // 2. Reject invalid slot data (startTime >= endTime, passingMarks > maxMarks, wrong-course subject)
    const badTimeRes = await postExaminationsRoute(
      await makeSignedAdminRequest(tenant.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          type: "SLOT",
          examScheduleId: examId,
          subjectId: tenant.subjectIdA1,
          examDate: "2026-11-12",
          startTime: "14:00",
          endTime: "10:00",
          examHallId: tenant.hallId1,
        },
      })
    );
    assert.equal(badTimeRes.status, 400);

    const badMarksRes = await postExaminationsRoute(
      await makeSignedAdminRequest(tenant.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          type: "SLOT",
          examScheduleId: examId,
          subjectId: tenant.subjectIdA1,
          examDate: "2026-11-12",
          startTime: "10:00",
          endTime: "13:00",
          maxMarks: 50,
          passingMarks: 60,
        },
      })
    );
    assert.equal(badMarksRes.status, 400);

    const wrongCourseRes = await postExaminationsRoute(
      await makeSignedAdminRequest(tenant.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          type: "SLOT",
          examScheduleId: examId,
          subjectId: tenant.subjectIdB1,
          examDate: "2026-11-12",
          startTime: "10:00",
          endTime: "13:00",
        },
      })
    );
    assert.equal(wrongCourseRes.status, 400);

    // 3. Create valid paper slot persisting full metadata
    const createSlotRes = await postExaminationsRoute(
      await makeSignedAdminRequest(tenant.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          type: "SLOT",
          examScheduleId: examId,
          subjectId: tenant.subjectIdA1,
          examDate: "2026-11-12",
          startTime: "10:00",
          endTime: "13:00",
          mode: "Practical",
          examHallId: tenant.hallId1,
          invigilatorId: tenant.staffId1,
          maxMarks: 100,
          passingMarks: 40,
          instructions: "Calculator allowed",
        },
      })
    );
    assert.equal(createSlotRes.status, 200);
    const createdSlotJson = await createSlotRes.json();
    const slotId = createdSlotJson.data.id;
    assert.equal(createdSlotJson.data.subjectId, tenant.subjectIdA1);
    assert.equal(createdSlotJson.data.mode, "Practical");
    assert.equal(createdSlotJson.data.examHallId, tenant.hallId1);
    assert.equal(createdSlotJson.data.invigilatorId, tenant.staffId1);
    assert.equal(createdSlotJson.data.maxMarks, 100);
    assert.equal(createdSlotJson.data.passingMarks, 40);
    assert.equal(createdSlotJson.data.instructions, "Calculator allowed");

    // 4. Update same slot via PUT (no duplication, updated fields persisted)
    const updateSlotRes = await putExaminationsRoute(
      await makeSignedAdminRequest(tenant.sessionPayload, "/api/admin/examinations", {
        method: "PUT",
        body: {
          type: "SLOT",
          id: slotId,
          examScheduleId: examId,
          subjectId: tenant.subjectIdA1,
          examDate: "2026-11-12",
          startTime: "09:30",
          endTime: "12:30",
          mode: "Both",
          examHallId: tenant.hallId1,
          invigilatorId: tenant.staffId1,
          maxMarks: 80,
          passingMarks: 32,
          instructions: "Bring lab manual",
        },
      })
    );
    assert.equal(updateSlotRes.status, 200);
    const updatedSlotJson = await updateSlotRes.json();
    assert.equal(updatedSlotJson.data.id, slotId);
    assert.equal(updatedSlotJson.data.startTime, "09:30");
    assert.equal(updatedSlotJson.data.mode, "Both");
    assert.equal(updatedSlotJson.data.maxMarks, 80);
    assert.equal(updatedSlotJson.data.instructions, "Bring lab manual");

    const slotCountAfterPut = await db.examSlot.count({ where: { examScheduleId: examId } });
    assert.equal(slotCountAfterPut, 1, "Updating a slot must not create duplicate rows");

    // 5. Conflict detection: Room double-booking in another exam or same exam
    const hallConflictRes = await postExaminationsRoute(
      await makeSignedAdminRequest(tenant.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          type: "SLOT",
          examScheduleId: examId,
          subjectId: tenant.subjectIdA2,
          examDate: "2026-11-12",
          startTime: "11:00",
          endTime: "14:00",
          examHallId: tenant.hallId1,
          invigilatorId: tenant.staffId2,
        },
      })
    );
    assert.equal(hallConflictRes.status, 409);
    const hallConflictJson = await hallConflictRes.json();
    assert.ok(
      hallConflictJson.conflicts?.some((c: any) => c.type === "HALL_DOUBLE_BOOKING"),
      "Should report HALL_DOUBLE_BOOKING conflict"
    );

    // 6. Conflict detection: Invigilator double-booking in different hall at overlapping time
    const invigConflictRes = await postExaminationsRoute(
      await makeSignedAdminRequest(tenant.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          type: "SLOT",
          examScheduleId: examId,
          subjectId: tenant.subjectIdA2,
          examDate: "2026-11-12",
          startTime: "11:00",
          endTime: "14:00",
          examHallId: tenant.hallId2,
          invigilatorId: tenant.staffId1,
        },
      })
    );
    assert.equal(invigConflictRes.status, 409);
    const invigConflictJson = await invigConflictRes.json();
    assert.ok(
      invigConflictJson.conflicts?.some((c: any) => c.type === "INVIGILATOR_DOUBLE_BOOKING"),
      "Should report INVIGILATOR_DOUBLE_BOOKING conflict"
    );

    // 7. Conflict detection: Duplicate subject in same examination even on different date
    const dupSubjectRes = await postExaminationsRoute(
      await makeSignedAdminRequest(tenant.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          type: "SLOT",
          examScheduleId: examId,
          subjectId: tenant.subjectIdA1,
          examDate: "2026-11-15",
          startTime: "10:00",
          endTime: "13:00",
          examHallId: tenant.hallId2,
          invigilatorId: tenant.staffId2,
        },
      })
    );
    assert.equal(dupSubjectRes.status, 409);
    const dupSubjectJson = await dupSubjectRes.json();
    assert.ok(
      dupSubjectJson.conflicts?.some((c: any) => c.type === "DUPLICATE_SUBJECT"),
      "Should report DUPLICATE_SUBJECT conflict"
    );

    // 8. Non-conflicting slot (distinct date or distinct non-overlapping window + free hall/invigilator)
    const validSecondSlotRes = await postExaminationsRoute(
      await makeSignedAdminRequest(tenant.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          type: "SLOT",
          examScheduleId: examId,
          subjectId: tenant.subjectIdA2,
          examDate: "2026-11-12",
          startTime: "14:00",
          endTime: "17:00",
          examHallId: tenant.hallId1,
          invigilatorId: tenant.staffId1,
          maxMarks: 100,
          passingMarks: 40,
        },
      })
    );
    assert.equal(validSecondSlotRes.status, 200);
    const secondSlotJson = await validSecondSlotRes.json();
    const secondSlotId = secondSlotJson.data.id;

    // 9. GET returns both slots with enriched invigilator/hall metadata, and updating slot1 never overwrites slot2
    const updateFirstAgainRes = await putExaminationsRoute(
      await makeSignedAdminRequest(tenant.sessionPayload, "/api/admin/examinations", {
        method: "PUT",
        body: {
          type: "SLOT",
          id: slotId,
          examScheduleId: examId,
          instructions: "First slot updated instructions",
        },
      })
    );
    assert.equal(updateFirstAgainRes.status, 200);

    const listRes = await getExaminationsRoute(
      await makeSignedAdminRequest(tenant.sessionPayload, "/api/admin/examinations")
    );
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    const fetchedExam = listJson.data.examinations.find((ex: any) => ex.id === examId);
    assert.ok(fetchedExam);
    assert.equal(fetchedExam.examSubjectSlots.length, 2);
    const s1 = fetchedExam.examSubjectSlots.find((s: any) => s.id === slotId);
    const s2 = fetchedExam.examSubjectSlots.find((s: any) => s.id === secondSlotId);
    assert.equal(s1?.instructions, "First slot updated instructions");
    assert.equal(s1?.mode, "Both");
    assert.equal(s2?.subjectId, tenant.subjectIdA2);
    assert.equal(s2?.instructions, "");
    assert.equal(s2?.invigilatorId, tenant.staffId1);

    // 10. DELETE removes target slot only, returning 404 if deleted again
    const deleteRes = await deleteExaminationsRoute(
      await makeSignedAdminRequest(
        tenant.sessionPayload,
        `/api/admin/examinations?type=SLOT&id=${secondSlotId}`,
        { method: "DELETE" }
      )
    );
    assert.equal(deleteRes.status, 200);
    assert.equal(await db.examSlot.count({ where: { examScheduleId: examId } }), 1);

    const secondDeleteRes = await deleteExaminationsRoute(
      await makeSignedAdminRequest(
        tenant.sessionPayload,
        `/api/admin/examinations?type=SLOT&id=${secondSlotId}`,
        { method: "DELETE" }
      )
    );
    assert.equal(secondDeleteRes.status, 404);
  } finally {
    await tenant.cleanup();
  }
});

test("B2-4: Cross-institution access to exams, slots, subjects, halls, and invigilators is strictly rejected", async () => {
  const alpha = await seedSyntheticExamTenant("ISOA");
  const beta = await seedSyntheticExamTenant("ISOB");
  try {
    const examRes = await postExaminationsRoute(
      await makeSignedAdminRequest(alpha.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          name: "Alpha Protected Exam",
          code: "ALP-EX-01",
          academicYearId: alpha.academicYearId,
          courseId: alpha.courseIdA,
          startDate: "2026-11-10",
          endDate: "2026-11-20",
        },
      })
    );
    const examJson = await examRes.json();
    assert.equal(examRes.status, 200, JSON.stringify(examJson));
    const alphaExamId = examJson.data.id;

    const alphaSlotRes = await postExaminationsRoute(
      await makeSignedAdminRequest(alpha.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          type: "SLOT",
          examScheduleId: alphaExamId,
          subjectId: alpha.subjectIdA1,
          examDate: "2026-11-12",
          startTime: "10:00",
          endTime: "13:00",
          examHallId: alpha.hallId1,
          invigilatorId: alpha.staffId1,
        },
      })
    );
    assert.equal(alphaSlotRes.status, 200);
    const alphaSlotId = (await alphaSlotRes.json()).data.id;

    // Beta cannot edit Alpha exam
    const crossPutExam = await putExaminationsRoute(
      await makeSignedAdminRequest(beta.sessionPayload, "/api/admin/examinations", {
        method: "PUT",
        body: {
          id: alphaExamId,
          name: "Hijacked",
        },
      })
    );
    assert.equal(crossPutExam.status, 404);

    // Beta cannot schedule slot inside Alpha exam
    const crossPostSlot = await postExaminationsRoute(
      await makeSignedAdminRequest(beta.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          type: "SLOT",
          examScheduleId: alphaExamId,
          subjectId: beta.subjectIdA1,
          examDate: "2026-11-14",
          startTime: "10:00",
          endTime: "13:00",
        },
      })
    );
    assert.equal(crossPostSlot.status, 404);

    // Beta cannot edit or delete Alpha slot
    const crossPutSlot = await putExaminationsRoute(
      await makeSignedAdminRequest(beta.sessionPayload, "/api/admin/examinations", {
        method: "PUT",
        body: {
          type: "SLOT",
          id: alphaSlotId,
          examScheduleId: alphaExamId,
          examDate: "2026-11-12",
          startTime: "11:00",
          endTime: "14:00",
        },
      })
    );
    assert.equal(crossPutSlot.status, 404);

    const crossDeleteSlot = await deleteExaminationsRoute(
      await makeSignedAdminRequest(
        beta.sessionPayload,
        `/api/admin/examinations?type=SLOT&id=${alphaSlotId}`,
        { method: "DELETE" }
      )
    );
    assert.equal(crossDeleteSlot.status, 404);

    // Beta cannot attach Alpha's hall, invigilator, or subject into Beta's own exam
    const betaExamRes = await postExaminationsRoute(
      await makeSignedAdminRequest(beta.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          name: "Beta Own Exam",
          code: "BET-EX-01",
          academicYearId: beta.academicYearId,
          courseId: beta.courseIdA,
          startDate: "2026-11-10",
          endDate: "2026-11-20",
        },
      })
    );
    assert.equal(betaExamRes.status, 200);
    const betaExamId = (await betaExamRes.json()).data.id;

    const crossSubjectRes = await postExaminationsRoute(
      await makeSignedAdminRequest(beta.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          type: "SLOT",
          examScheduleId: betaExamId,
          subjectId: alpha.subjectIdA1,
          examDate: "2026-11-12",
          startTime: "10:00",
          endTime: "13:00",
        },
      })
    );
    assert.equal(crossSubjectRes.status, 404);

    const crossHallRes = await postExaminationsRoute(
      await makeSignedAdminRequest(beta.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          type: "SLOT",
          examScheduleId: betaExamId,
          subjectId: beta.subjectIdA1,
          examDate: "2026-11-12",
          startTime: "10:00",
          endTime: "13:00",
          examHallId: alpha.hallId1,
        },
      })
    );
    assert.equal(crossHallRes.status, 404);

    const crossInvigilatorRes = await postExaminationsRoute(
      await makeSignedAdminRequest(beta.sessionPayload, "/api/admin/examinations", {
        method: "POST",
        body: {
          type: "SLOT",
          examScheduleId: betaExamId,
          subjectId: beta.subjectIdA1,
          examDate: "2026-11-12",
          startTime: "10:00",
          endTime: "13:00",
          invigilatorId: alpha.staffId1,
        },
      })
    );
    assert.equal(crossInvigilatorRes.status, 404);
  } finally {
    await alpha.cleanup();
    await beta.cleanup();
  }
});

test("B3-2: Conflict utility detects class cohort clash errors and same-course warnings accurately", () => {
  const existing = [
    {
      id: "slot-1",
      examinationId: "exam-1",
      subjectId: "sub-1",
      subjectCode: "CS101",
      subjectName: "Algorithms",
      examDate: "2026-11-12",
      startTime: "10:00",
      endTime: "13:00",
      hallId: "hall-1",
      hallName: "Hall A",
      invigilatorId: "staff-1",
      invigilatorName: "Prof A",
      classId: "class-1",
      courseId: "course-cse",
    },
  ];

  // Same class overlap in different hall & invigilator -> CLASS_SCHEDULE_CLASH error
  const classClash = detectExamSlotConflicts(
    {
      examinationId: "exam-2",
      subjectId: "sub-2",
      subjectCode: "CS102",
      subjectName: "OS",
      examDate: "2026-11-12",
      startTime: "12:00",
      endTime: "15:00",
      hallId: "hall-2",
      hallName: "Hall B",
      invigilatorId: "staff-2",
      invigilatorName: "Prof B",
      classId: "class-1",
      courseId: "course-cse",
    },
    existing
  );
  assert.ok(classClash.some((c) => c.type === "CLASS_SCHEDULE_CLASH" && c.severity === "error"));

  // Same course, different class -> warning (non-blocking)
  const courseOverlap = detectExamSlotConflicts(
    {
      examinationId: "exam-2",
      subjectId: "sub-2",
      subjectCode: "CS102",
      subjectName: "OS",
      examDate: "2026-11-12",
      startTime: "12:00",
      endTime: "15:00",
      hallId: "hall-2",
      hallName: "Hall B",
      invigilatorId: "staff-2",
      invigilatorName: "Prof B",
      classId: "class-2",
      courseId: "course-cse",
    },
    existing
  );
  assert.ok(courseOverlap.some((c) => c.type === "CLASS_SCHEDULE_CLASH" && c.severity === "warning"));
  assert.equal(countSlotsWithConflicts([...existing, {
    id: "slot-2",
    examinationId: "exam-2",
    subjectId: "sub-2",
    subjectCode: "CS102",
    subjectName: "OS",
    examDate: "2026-11-12",
    startTime: "10:00",
    endTime: "13:00",
    hallId: "hall-1",
    hallName: "Hall A",
    invigilatorId: "staff-2",
    invigilatorName: "Prof B",
    classId: "class-2",
    courseId: "course-cse",
  }]), 2);
});
