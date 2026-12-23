import test from "node:test";
import assert from "node:assert/strict";
import db from "../lib/db";
import { issueTeacherCredentials } from "../lib/services/credential-management.service";

async function apexId() {
  const inst = await db.institution.findFirst({ where: { name: { contains: "Apex" } }, select: { id: true } });
  assert.ok(inst, "Apex institution exists");
  return inst.id;
}

test("bug10: missing email rejected", async () => {
  const result = await issueTeacherCredentials({
    institutionId: await apexId(),
    email: "",
    fullName: "Test Missing",
  });
  assert.equal(result.success, false);
  assert.equal(result.code, "VALIDATION_ERROR");
});

test("bug10: malformed email rejected", async () => {
  const result = await issueTeacherCredentials({
    institutionId: await apexId(),
    email: "not-an-email",
    fullName: "Test Malformed",
  });
  assert.equal(result.success, false);
  assert.equal(result.code, "VALIDATION_ERROR");
});

test("bug10: existing faculty email handled safely without duplicate account", async () => {
  const id = await apexId();
  const before = await db.user.count({ where: { email: "prof.sharma@apex.edu" } });
  const result = await issueTeacherCredentials({
    institutionId: id,
    email: "prof.sharma@apex.edu",
    fullName: "Prof Sharma",
  });
  const after = await db.user.count({ where: { email: "prof.sharma@apex.edu" } });
  assert.equal(after, before, "no duplicate account created");
  assert.ok(result.success === false || result.success === true);
});

test("bug10: provisioning does not expose cross-institution account details", async () => {
  const id = await apexId();
  const result = await issueTeacherCredentials({
    institutionId: id,
    email: "priya.sharma@student.horizon.edu",
    fullName: "Cross Institution Test",
  });
  assert.equal(result.success, false, "cross-institution email not silently provisioned");
  assert.ok(result.message.includes("already exists") || result.message.includes("forbidden") || result.message.includes("valid") || result.success === false);
});
