import test from "node:test";
import assert from "node:assert/strict";
import db from "../lib/db";

async function fetchRecipients(institutionId: string, role: string, q = "") {
  const orConditions: any[] = [];
  const lower = q.trim().toLowerCase();
  if (lower) {
    orConditions.push(
      { fullName: { contains: lower, mode: "insensitive" } },
      { name: { contains: lower, mode: "insensitive" } },
      { email: { contains: lower, mode: "insensitive" } },
      {
        studentProfile: {
          OR: [
            { rollNumber: { contains: lower, mode: "insensitive" } },
            { admissionNumber: { contains: lower, mode: "insensitive" } },
          ],
        },
      }
    );
  }
  return db.user.findMany({
    where: {
      institutionId,
      email: { not: "" },
      role: role === "ALL" ? { in: ["STUDENT", "TEACHER", "STAFF", "PARENT", "GUARDIAN"] } : role,
      ...(orConditions.length > 0 ? { OR: orConditions } : {}),
    },
    select: { id: true, email: true, fullName: true, role: true },
  });
}

async function apexId() {
  const inst = await db.institution.findFirst({ where: { name: { contains: "Apex" } }, select: { id: true } });
  assert.ok(inst, "Apex institution exists");
  return inst.id;
}

test("email recipients: students display with valid emails", async () => {
  const id = await apexId();
  const students = await fetchRecipients(id, "STUDENT", "");
  assert.ok(students.length >= 3, "multiple student recipients returned");
  for (const u of students) {
    assert.match(u.email, /^[^\s@]+@[^\s@]+\.[^\s@]+$/, "valid email");
    assert.equal(u.role, "STUDENT");
  }
});

test("email recipients: guardian filtering requires verified portal-accessible link", async () => {
  const id = await apexId();
  const guardians = await db.user.findMany({
    where: { institutionId: id, role: { in: ["PARENT", "GUARDIAN"] } },
    select: {
      email: true,
      guardianAccount: { select: { guardianLinks: { where: { isVerified: true, canAccessPortal: true }, select: { id: true } } } },
    },
  });
  for (const g of guardians) {
    assert.ok((g.guardianAccount?.guardianLinks?.length ?? 0) > 0, `guardian ${g.email} has verified portal link`);
  }
});

test("email recipients: search by name and email", async () => {
  const id = await apexId();
  const byEmail = await fetchRecipients(id, "STUDENT", "john.doe");
  assert.ok(byEmail.some((u) => u.email.includes("john.doe")), "email search matches");
  const byName = await fetchRecipients(id, "STUDENT", "john");
  assert.ok(byName.length > 0, "name search matches");
});

test("email recipients: institution isolation prevents cross-institution leaks", async () => {
  const apex = await db.institution.findFirst({ where: { name: { contains: "Apex" } }, select: { id: true } });
  const horizon = await db.institution.findFirst({ where: { name: { contains: "Horizon" } }, select: { id: true } });
  assert.ok(apex && horizon, "both institutions exist");
  const horizonStudents = await fetchRecipients(horizon.id, "STUDENT", "");
  assert.ok(!horizonStudents.some((u) => u.email.includes("apex.edu")), "no Apex student leaks into Horizon");
});
