import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import db from "../lib/db";
import { updateStudent } from "../lib/services/institution-admin.service";
import { resolveStudentImportOutboxRecipient } from "../lib/services/student-import-approval.service";
import { normalizeStudentEmail, normalizeStudentGender, normalizeStudentStatus } from "../lib/services/student-profile-update";
import { getRoleLandingRoute, resolveSafeAdminRedirectTarget } from "../lib/security/rbac";

type Test = { name: string; run: () => Promise<void> | void };
const tests: Test[] = [];
function test(name: string, run: Test["run"]) { tests.push({ name, run }); }

const institutionId = "0772a46b-05dd-4ee7-beaa-f39e423bbf23";
const studentId = "8033b64b-3170-4d10-89ad-ec85052e4fd2";
const userId = "11111111-2222-4333-8444-555555555555";
const importRecordId = "33333333-3333-4333-8333-333333333333";

function mockUpdateTransaction(options: { linked?: boolean; conflict?: boolean; foreign?: boolean }) {
  const calls: any = { studentUpdate: null, userUpdate: null };
  const linkedUser = options.linked ? {
    id: userId,
    email: "old.login@example.invalid",
    institutionId: options.foreign ? "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee" : institutionId,
    role: "STUDENT",
  } : null;
  const tx = {
    student: {
      findFirst: async (args: any) => {
        assert.equal(args.where.institutionId, institutionId);
        return options.foreign
          ? { id: studentId, userId, user: linkedUser }
          : { id: studentId, institutionId, userId: linkedUser?.id || null, user: linkedUser };
      },
      update: async (args: any) => { calls.studentUpdate = args; return { id: studentId }; },
    },
    user: {
      findFirst: async () => options.conflict ? { id: "another-user" } : null,
      findUnique: async ({ where }: any) => ({ id: where.id }),
      update: async (args: any) => { calls.userUpdate = args; return { id: userId }; },
    },
    $executeRaw: async () => 1,
  };
  const originalTransaction = (db as any).$transaction;
  (db as any).$transaction = async (callback: (client: any) => unknown) => callback(tx);
  return { calls, restore: () => { (db as any).$transaction = originalTransaction; } };
}

test("email, gender and status inputs normalize browser labels and validate", () => {
  assert.equal(normalizeStudentEmail("  New.Student@Example.Invalid "), "new.student@example.invalid");
  assert.equal(normalizeStudentGender("Male"), "MALE");
  assert.equal(normalizeStudentGender("Female"), "FEMALE");
  assert.equal(normalizeStudentStatus("Active"), "ACTIVE");
  assert.equal(normalizeStudentStatus("Archived"), "ARCHIVED");
  assert.throws(() => normalizeStudentEmail("not-an-email"), /valid student email/i);
  assert.throws(() => normalizeStudentGender("unknown"), /valid student gender/i);
  assert.throws(() => normalizeStudentStatus("deleted"), /valid student status/i);
});

test("editing a linked student synchronizes only that student's login email in one tenant-scoped transaction", async () => {
  const mock = mockUpdateTransaction({ linked: true });
  try {
    await updateStudent(institutionId, studentId, {
      email: " New.Login@Example.Invalid ", gender: "Male", status: "Active", phone: "+91 9876543210",
    });
    assert.equal(mock.calls.studentUpdate.where.id, studentId);
    assert.equal(mock.calls.studentUpdate.data.email, "new.login@example.invalid");
    assert.equal(mock.calls.studentUpdate.data.gender, "MALE");
    assert.equal(mock.calls.studentUpdate.data.status, "ACTIVE");
    assert.deepEqual(mock.calls.userUpdate, { where: { id: userId }, data: { email: "new.login@example.invalid" } });
  } finally { mock.restore(); }
});

test("editing an unlinked student changes only the student contact email", async () => {
  const mock = mockUpdateTransaction({ linked: false });
  try {
    await updateStudent(institutionId, studentId, { email: "contact@example.invalid" });
    assert.equal(mock.calls.studentUpdate.data.email, "contact@example.invalid");
    assert.equal(mock.calls.userUpdate, null);
  } finally { mock.restore(); }
});

test("duplicate login email and foreign linked account reject without writes", async () => {
  const duplicate = mockUpdateTransaction({ linked: true, conflict: true });
  try {
    await assert.rejects(() => updateStudent(institutionId, studentId, { email: "taken@example.invalid" }), /already used/i);
    assert.equal(duplicate.calls.studentUpdate, null);
    assert.equal(duplicate.calls.userUpdate, null);
  } finally { duplicate.restore(); }

  const foreign = mockUpdateTransaction({ linked: true, foreign: true });
  try {
    await assert.rejects(() => updateStudent(institutionId, studentId, { email: "new@example.invalid" }), /invalid for this institution/i);
    assert.equal(foreign.calls.studentUpdate, null);
    assert.equal(foreign.calls.userUpdate, null);
  } finally { foreign.restore(); }
});

test("queued approval notifications resolve only the current same-tenant student account recipient", async () => {
  const originalStudentFindFirst = (db.student as any).findFirst;
  const originalRecordFindFirst = (db.studentImportRecord as any).findFirst;
  const currentUser = {
    id: userId,
    email: "current.student@example.invalid",
    fullName: "Test Student",
    institutionId,
    role: "STUDENT",
  };
  try {
    let receivedRecordQuery: any = null;
    (db.studentImportRecord as any).findFirst = async (args: any) => {
      receivedRecordQuery = args;
      if (args.where.institutionId !== institutionId) return null;
      if (args.where.approvalStatus === "REJECTED") {
        return {
          id: args.where.id,
          institutionId,
          approvalStatus: "REJECTED",
          studentId: null,
          email: "updated.import.contact@example.invalid",
          fullName: "Rejected Test Student",
        };
      }
      if (args.where.approvalStatus === "APPROVED" && args.where.studentId === studentId) {
        return { id: args.where.id, institutionId, studentId };
      }
      return null;
    };
    let receivedStudentQuery: any = null;
    (db.student as any).findFirst = async (args: any) => {
      receivedStudentQuery = args;
      if (args.where.institutionId !== institutionId || args.where.id !== studentId || args.where.userId !== userId) return null;
      return { id: studentId, institutionId, userId, user: currentUser };
    };
    const recipient = await resolveStudentImportOutboxRecipient({
      purpose: "STUDENT_IMPORT_APPROVED",
      studentImportRecordId: importRecordId,
      studentId,
      userId,
    }, institutionId);
    assert.equal(recipient?.email, currentUser.email);
    assert.equal(recipient?.name, currentUser.fullName);
    assert.equal(recipient?.userId, userId);
    assert.deepEqual(receivedRecordQuery.where, {
      id: importRecordId,
      institutionId,
      approvalStatus: "APPROVED",
      studentId,
    });
    assert.deepEqual(receivedStudentQuery.where, { id: studentId, institutionId, userId });

    const mismatch = await resolveStudentImportOutboxRecipient({
      purpose: "STUDENT_ACCOUNT_ACTIVATION",
      studentImportRecordId: importRecordId,
      studentId,
      userId: "22222222-2222-4222-8222-222222222222",
    }, institutionId);
    assert.equal(mismatch, null);

    const rejectedRecipient = await resolveStudentImportOutboxRecipient({
      purpose: "STUDENT_IMPORT_REJECTED",
      studentImportRecordId: importRecordId,
      studentId: null,
    }, institutionId);
    assert.equal(rejectedRecipient?.email, "updated.import.contact@example.invalid");
    assert.equal(rejectedRecipient?.name, "Rejected Test Student");
    assert.equal(receivedRecordQuery.where.approvalStatus, "REJECTED");
    assert.equal(receivedRecordQuery.where.institutionId, institutionId);

    const mismatchedRejectedRecord = await resolveStudentImportOutboxRecipient({
      purpose: "STUDENT_IMPORT_REJECTED",
      studentImportRecordId: importRecordId,
      studentId,
    }, institutionId);
    assert.equal(mismatchedRejectedRecord, null);
  } finally {
    (db.student as any).findFirst = originalStudentFindFirst;
    (db.studentImportRecord as any).findFirst = originalRecordFindFirst;
  }
});

test("student edit UI waits for successful API response before updating local data", () => {
  const source = fs.readFileSync(path.resolve("app/admin/students/page.tsx"), "utf8");
  const apiCheck = source.indexOf("if (!response.ok || !result?.success || !result.data)");
  const localUpdate = source.indexOf("updateStudent(editingStudent.id", apiCheck);
  assert.ok(apiCheck >= 0 && localUpdate > apiCheck);
  assert.match(source.slice(apiCheck, localUpdate), /throw new Error/);
});

test("credential status avoids cache and student portal retains dashboard landing and first-login protection", () => {
  const modal = fs.readFileSync(path.resolve("components/admin/CredentialManagementModal.tsx"), "utf8");
  assert.match(modal, /cache: "no-store"/);
  assert.equal(getRoleLandingRoute("STUDENT"), "/student/dashboard");
  assert.equal(resolveSafeAdminRedirectTarget("/admin/approvals", "STUDENT", [], "/student/dashboard"), "/student/dashboard");
  const guard = fs.readFileSync(path.resolve("lib/security/portal-page-guard.ts"), "utf8");
  const banner = fs.readFileSync(path.resolve("components/shared/MustChangePasswordBanner.tsx"), "utf8");
  const login = fs.readFileSync(path.resolve("app/login/page.tsx"), "utf8");
  const outbox = fs.readFileSync(path.resolve("lib/services/student-import-approval.service.ts"), "utf8");
  const credentialService = fs.readFileSync(path.resolve("lib/services/credential-management.service.ts"), "utf8");
  assert.match(guard, /verifyPortalPageAccess/);
  assert.match(banner, /isMandatory=\{true\}/);
  assert.match(login, /redirectUrl/);
  const recipientResolver = outbox.slice(outbox.indexOf("export async function resolveStudentImportOutboxRecipient"));
  assert.match(outbox, /resolveStudentImportOutboxRecipient\(job, institutionId\)/);
  assert.match(recipientResolver, /record\.studentId !== job\.studentId/);
  assert.match(recipientResolver, /student\.userId !== job\.userId/);
  assert.match(recipientResolver, /user\.institutionId !== institutionId/);
  assert.ok(credentialService.indexOf("student.email ||") < credentialService.indexOf("student.institutionalEmail ||"));
});

async function main() {
  let failed = 0;
  for (const item of tests) {
    try { await item.run(); console.log(`PASS ${item.name}`); }
    catch (error) { failed++; console.error(`FAIL ${item.name}:`, error); }
  }
  console.log(`${tests.length - failed}/${tests.length} tests passed`);
  if (failed) process.exitCode = 1;
}
void main();
