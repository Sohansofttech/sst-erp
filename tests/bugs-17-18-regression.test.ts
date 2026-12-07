import "dotenv/config";
import assert from "node:assert/strict";
import { test } from "node:test";
import db from "../lib/db";
import { createEvent, getEvents } from "../lib/services/institution-admin.service";
import { issueTeacherCredentials, getUserCredentialStatus } from "../lib/services/credential-management.service";

const ADMIN_USER_ID = "aaaaaaaa-1111-4111-8111-111111111111";

async function ensureInstitution() {
  const inst = await db.institution.findFirst({
    where: { isActive: true },
  });
  assert.ok(inst, "An active institution must exist in the test database");
  return inst;
}

async function ensureAdminUser(institutionId: string) {
  let user = await db.user.findUnique({ where: { id: ADMIN_USER_ID } });
  if (!user) {
    user = await db.user.create({
      data: {
        id: ADMIN_USER_ID,
        institutionId,
        email: "admin@test.edu",
        fullName: "Test Admin",
        role: "ADMIN",
        isActive: true,
        status: "ACTIVE",
        passwordHash: null,
      },
    });
  }
  return user;
}

async function ensureTeacher(institutionId: string, email: string, fullName: string) {
  let user: any = await db.user.findFirst({
    where: { institutionId, email: email.toLowerCase() },
    include: { teacherProfile: true },
  });
  if (!user) {
    user = await db.user.create({
      data: {
        institutionId,
        email: email.toLowerCase(),
        fullName,
        role: "TEACHER",
        isActive: false,
        status: "INACTIVE",
        passwordHash: null,
      },
    });
  }
  let teacher: any = user.teacherProfile;
  if (!teacher) {
    teacher = await db.teacher.create({
      data: {
        institutionId,
        userId: user.id,
        employeeId: `TCH-${Date.now().toString().slice(-4)}`,
        department: "Computer Science",
        designation: "Assistant Professor",
      },
    });
  }
  return { user, teacher };
}

test("Bug 17: createEvent persists hostTeacherId and notifies host teacher", async () => {
  const inst = await ensureInstitution();
  await ensureAdminUser(inst.id);

  const { teacher } = await ensureTeacher(inst.id, "host.faculty@test.edu", "Dr. Host Faculty");

  const event = await createEvent(inst.id, {
    title: "Annual Tech Symposium",
    description: "Annual technical symposium",
    category: "ACADEMIC",
    eventDate: new Date("2026-12-15"),
    venue: "Main Auditorium",
    organizer: "Dept of CSE",
    hostTeacherId: teacher.id,
  });

  assert.equal(event.hostTeacherId, teacher.id, "hostTeacherId must be persisted");
  assert.ok(event.hostTeacher, "hostTeacher relation must be populated");
  assert.equal(event.hostTeacher.userId, teacher.userId, "hostTeacher userId must match");

  // Verify host teacher notification was created
  const hostNotif = await db.notificationRecipient.findFirst({
    where: {
      userId: teacher.userId,
      notification: {
        institutionId: inst.id,
        title: { contains: "Campus Event Host" },
      },
    },
  });
  assert.ok(hostNotif, "Host teacher must receive in-app notification");

  // Cleanup
  await db.notificationRecipient.deleteMany({
    where: { notification: { institutionId: inst.id, title: { contains: "Campus Event Host" } } },
  });
  await db.notification.deleteMany({
    where: { institutionId: inst.id, title: { contains: "Campus Event Host" } },
  });
  await db.event.delete({ where: { id: event.id } });
  await db.teacher.delete({ where: { id: teacher.id } });
  await db.user.delete({ where: { id: teacher.userId } });
});

test("Bug 17: createEvent rejects invalid hostTeacherId (cross-institution or non-existent)", async () => {
  const inst = await ensureInstitution();
  await ensureAdminUser(inst.id);

  // Use a non-existent UUID teacherId
  const fakeTeacherId = "00000000-0000-4000-8000-000000000000";

  let threw = false;
  try {
    await createEvent(inst.id, {
      title: "Invalid Host Event",
      description: "Test",
      category: "ACADEMIC",
      eventDate: new Date("2026-12-15"),
      venue: "Hall",
      organizer: "Admin",
      hostTeacherId: fakeTeacherId,
    });
  } catch (err: any) {
    threw = true;
    assert.equal(err.statusCode, 400, "Must return 400 for non-existent hostTeacherId");
    assert.match(err.message, /not a teacher in this institution/, "Message must reference institution");
  }
  assert.ok(threw, "createEvent must throw for non-existent hostTeacherId");
});

test("Bug 17: getEvents includes hostTeacher relation", async () => {
  const inst = await ensureInstitution();
  await ensureAdminUser(inst.id);

  const { teacher } = await ensureTeacher(inst.id, "list.faculty@test.edu", "Prof. List Faculty");

  await createEvent(inst.id, {
    title: "Listed Event",
    description: "Test",
    category: "ACADEMIC",
    eventDate: new Date("2026-12-20"),
    venue: "Lab",
    organizer: "Dept",
    hostTeacherId: teacher.id,
  });

  const events = await getEvents(inst.id);
  const found = events.find((e) => e.title === "Listed Event");
  assert.ok(found, "Event must be found in getEvents");
  assert.ok(found.hostTeacher, "hostTeacher must be included in getEvents result");
  assert.equal(found.hostTeacher.userId, teacher.userId, "hostTeacher userId must match");

  // Cleanup
  await db.event.deleteMany({ where: { institutionId: inst.id, title: "Listed Event" } });
  await db.teacher.delete({ where: { id: teacher.id } });
  await db.user.delete({ where: { id: teacher.userId } });
});

test("Bug 18: issueTeacherCredentials finds existing teacher by valid UUID teacherId", async () => {
  const inst = await ensureInstitution();

  const { teacher } = await ensureTeacher(inst.id, "cred.find@test.edu", "Dr. Credential Find");

  const result = await issueTeacherCredentials({
    institutionId: inst.id,
    teacherId: teacher.id,
    email: "cred.find@test.edu",
    fullName: "Dr. Credential Find",
    designation: "Assistant Professor",
    department: "Computer Science",
    actorUserId: ADMIN_USER_ID,
  });

  assert.ok(result.success, "issueTeacherCredentials must succeed");
  assert.ok(result.userId, "userId must be returned");
  assert.ok(result.email, "email must be returned");

  // Cleanup
  await db.teacher.delete({ where: { id: teacher.id } });
  await db.user.delete({ where: { id: teacher.userId } });
});

test("Bug 18: issueTeacherCredentials creates teacher profile when User with TEACHER role exists but no Teacher record", async () => {
  const inst = await ensureInstitution();

  // Create a User with TEACHER role but NO Teacher profile (simulating the Bug 18 scenario)
  const user = await db.user.create({
    data: {
      institutionId: inst.id,
      email: "no.teacher.profile@test.edu",
      fullName: "No Teacher Profile",
      role: "TEACHER",
      isActive: false,
      status: "INACTIVE",
      passwordHash: null,
    },
  });

  const result = await issueTeacherCredentials({
    institutionId: inst.id,
    userId: user.id,
    email: "no.teacher.profile@test.edu",
    fullName: "No Teacher Profile",
    designation: "Assistant Professor",
    department: "Computer Science",
    actorUserId: ADMIN_USER_ID,
  });

  assert.ok(result.success, "issueTeacherCredentials must succeed when User exists with TEACHER role");
  assert.ok(result.userId, "userId must be returned");
  assert.equal(result.userId, user.id, "userId must match the User");

  // Verify Teacher profile was created
  const createdTeacher = await db.teacher.findFirst({
    where: { institutionId: inst.id, userId: user.id },
  });
  assert.ok(createdTeacher, "Teacher profile must be auto-created");

  // Cleanup
  await db.teacher.delete({ where: { id: createdTeacher!.id } });
  await db.user.delete({ where: { id: user.id } });
});

test("Bug 18: issueTeacherCredentials rejects non-teaching designation", async () => {
  const inst = await ensureInstitution();

  const { user, teacher } = await ensureTeacher(inst.id, "non.teaching@test.edu", "Mr. Non Teaching");

  // Override designation to a non-teaching one
  await db.teacher.update({
    where: { id: teacher.id },
    data: { designation: "Accountant" },
  });

  const result = await issueTeacherCredentials({
    institutionId: inst.id,
    teacherId: teacher.id,
    email: "non.teaching@test.edu",
    fullName: "Mr. Non Teaching",
    designation: "Accountant",
    department: "Accounts",
    actorUserId: ADMIN_USER_ID,
  });

  assert.ok(!result.success, "issueTeacherCredentials must fail for non-teaching designation");
  assert.equal(result.code, "VALIDATION_ERROR", "Code must be VALIDATION_ERROR");

  // Cleanup
  await db.teacher.delete({ where: { id: teacher.id } });
  await db.user.delete({ where: { id: user.id } });
});

test("Bug 18: getUserCredentialStatus resolves teacher by non-UUID entityId (email lookup)", async () => {
  const inst = await ensureInstitution();

  const { teacher } = await ensureTeacher(inst.id, "status.email@test.edu", "Ms. Status Email");

  const status = await getUserCredentialStatus(inst.id, "TEACHER", "status.email@test.edu");

  assert.ok(status, "getUserCredentialStatus must return status");
  assert.ok(status.userId, "Must resolve userId by email");
  assert.equal(status.email, "status.email@test.edu", "Email must match");

  // Cleanup
  await db.teacher.delete({ where: { id: teacher.id } });
  await db.user.delete({ where: { id: teacher.userId } });
});

test("Bug 18: getUserCredentialStatus auto-heals User with TEACHER role but no Teacher record", async () => {
  const inst = await ensureInstitution();
  const ts = Date.now().toString().slice(-6);

  // Create User with TEACHER role but no Teacher profile
  const user = await db.user.create({
    data: {
      institutionId: inst.id,
      email: `auto.heal.${ts}@test.edu`,
      fullName: "Auto Heal User",
      role: "TEACHER",
      isActive: false,
      status: "INACTIVE",
      passwordHash: null,
    },
  });

  const status = await getUserCredentialStatus(inst.id, "TEACHER", user.id);

  assert.ok(status, "getUserCredentialStatus must return status");
  assert.ok(status.userId, "User must be resolved");
  assert.equal(status.userId, user.id, "User ID must match");

  // Cleanup
  await db.user.delete({ where: { id: user.id } });
});
