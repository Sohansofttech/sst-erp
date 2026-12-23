import test from "node:test";
import assert from "node:assert/strict";
import db from "../lib/db";
import {
  archiveOrDeleteStudent,
  restoreStudent,
  getStudents,
} from "../lib/services/institution-admin.service";

async function apex() {
  const inst = await db.institution.findFirst({ where: { name: { contains: "Apex" } }, select: { id: true } });
  assert.ok(inst, "Apex institution exists");
  const student = await db.student.findFirst({ where: { institutionId: inst.id }, orderBy: { createdAt: "asc" } });
  assert.ok(student, "Apex student exists");
  return { instId: inst.id, studentId: student.id };
}

test("bug9: archive then restore persists and returns to active list", async () => {
  const { instId, studentId } = await apex();
  const activeBefore = (await getStudents(instId, { status: "ACTIVE" })).some((s) => s.id === studentId);
  assert.ok(activeBefore, "student active before archive");

  const archived = await archiveOrDeleteStudent(instId, studentId, "ARCHIVE");
  assert.ok(archived, "archive returns result");
  assert.equal(archived.status, "INACTIVE", "database status set inactive");

  const activeAfter = (await getStudents(instId, { status: "ACTIVE" })).some((s) => s.id === studentId);
  assert.ok(!activeAfter, "student absent from active list");

  const restored = await restoreStudent(instId, studentId);
  assert.ok(restored.success === true, "restore returns success");
  assert.equal(restored.data?.status, "ACTIVE", "database status restored active");

  const activeFinal = (await getStudents(instId, { status: "ACTIVE" })).some((s) => s.id === studentId);
  assert.ok(activeFinal, "student reappears in active list after restore");
});

test("bug9: repeated archive/restore is safe and idempotent", async () => {
  const { instId, studentId } = await apex();
  await archiveOrDeleteStudent(instId, studentId, "ARCHIVE");
  const second = await archiveOrDeleteStudent(instId, studentId, "ARCHIVE");
  assert.ok(second, "repeat archive does not throw");
  const restored = await restoreStudent(instId, studentId);
  assert.ok(restored.success === true, "restore after repeat archive succeeds");
});

test("bug9: delete is refused when historical records exist", async () => {
  const { instId, studentId } = await apex();
  let threw = false;
  try {
    await archiveOrDeleteStudent(instId, studentId, "DELETE");
  } catch {
    threw = true;
  }
  assert.ok(threw, "delete of student with history refused");
});
