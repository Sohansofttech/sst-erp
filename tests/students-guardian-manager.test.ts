import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";
import { NextRequest } from "next/server";

const INSTITUTION_ID = "11111111-1111-4111-8111-111111111111";
const GUARDIAN_ID = "22222222-2222-4222-8222-222222222222";
const STUDENT_ONE_ID = "33333333-3333-4333-8333-333333333333";
const STUDENT_TWO_ID = "44444444-4444-4444-8444-444444444444";

function mockModules(mocks: Record<string, unknown>) {
  const originalLoad = Reflect.get(Module, "_load");
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (Object.prototype.hasOwnProperty.call(mocks, request)) return mocks[request];
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });
  return () => Reflect.set(Module, "_load", originalLoad);
}

test("guardian APIs add, edit, and manage links using the tenant-scoped existing routes", async () => {
  const calls: Array<{ action: string; args: unknown[] }> = [];
  const restore = mockModules({
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => ({ institutionId: INSTITUTION_ID, userId: "55555555-5555-4555-8555-555555555555" }),
      handleAdminApiError: (error: Error) => new Response(JSON.stringify({ success: false, error: error.message }), { status: 500 }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/security/rbac": { PERMISSIONS: {}, hasPermission: () => true },
    "@/lib/services/institution-admin.service": {
      getGuardians: async () => [],
      createGuardian: async (...args: unknown[]) => { calls.push({ action: "create", args }); return { id: GUARDIAN_ID }; },
      updateGuardian: async (...args: unknown[]) => { calls.push({ action: "update", args }); return { id: GUARDIAN_ID }; },
      unlinkGuardianFromStudent: async (...args: unknown[]) => { calls.push({ action: "unlink", args }); return { removedCount: 1 }; },
      archiveGuardian: async (...args: unknown[]) => { calls.push({ action: "archive", args }); return { message: "archived" }; },
      restoreGuardian: async () => ({}),
      getGuardianDependencies: async () => ({}),
    },
  });

  try {
    const { POST, PUT, DELETE } = await import(`../app/api/admin/guardians/route?guardian-ui-${Date.now()}`);
    const postGuardian = (studentId: string) => POST(new NextRequest("http://localhost/api/admin/guardians", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Asha Parent",
        relationship: "Mother",
        phone: "9876543210",
        email: "asha@example.test",
        studentId,
        isVerified: false,
        canAccessPortal: false,
      }),
    }));

    assert.equal((await postGuardian(STUDENT_ONE_ID)).status, 200);
    assert.equal((await postGuardian(STUDENT_TWO_ID)).status, 200);
    assert.equal(calls.filter((call) => call.action === "create").length, 2);
    assert.equal((calls[0].args[0]), INSTITUTION_ID);
    assert.equal((calls[0].args[1] as { studentId: string }).studentId, STUDENT_ONE_ID);
    assert.equal((calls[1].args[1] as { email: string }).email, "asha@example.test");
    assert.equal((calls[1].args[1] as { studentId: string }).studentId, STUDENT_TWO_ID);

    const update = await PUT(new NextRequest("http://localhost/api/admin/guardians", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: GUARDIAN_ID, fullName: "Asha Parent Updated", phone: "9876543211" }),
    }));
    assert.equal(update.status, 200);
    assert.equal(calls.find((call) => call.action === "update")?.args[0], INSTITUTION_ID);

    const unlink = await DELETE(new NextRequest(
      `http://localhost/api/admin/guardians?id=${GUARDIAN_ID}&studentId=${STUDENT_ONE_ID}`,
      { method: "DELETE" }
    ));
    assert.equal(unlink.status, 200);
    assert.deepEqual(calls.find((call) => call.action === "unlink")?.args.slice(0, 3), [
      INSTITUTION_ID,
      GUARDIAN_ID,
      STUDENT_ONE_ID,
    ]);
    assert.equal(calls.some((call) => call.action === "archive"), false);
  } finally {
    restore();
  }
});

test("createGuardian reuses one guardian account when linking a second student", async () => {
  const links = new Map<string, unknown>();
  let guardianCreateCalls = 0;
  const guardianAccount = {
    id: GUARDIAN_ID,
    institutionId: INSTITUTION_ID,
    userId: "55555555-5555-4555-8555-555555555555",
    fullName: "Asha Parent",
    phone: "9876543210",
    relationship: "Mother",
    occupation: "Teacher",
    createdAt: new Date("2026-01-01T00:00:00Z"),
  };
  const user = {
    id: guardianAccount.userId,
    institutionId: INSTITUTION_ID,
    role: "PARENT",
    email: "asha@example.test",
    status: "ACTIVE",
    passwordHash: "$2-existing-hash",
    guardianAccount,
  };
  const tx = {
    student: { findFirst: async ({ where }: { where: { id: string; institutionId: string } }) => ({ ...where, fullName: "Student" }) },
    user: {
      findFirst: async () => user,
      findUnique: async () => user,
    },
    guardianAccount: {
      create: async () => { guardianCreateCalls += 1; return guardianAccount; },
      update: async () => guardianAccount,
    },
    guardianLink: {
      upsert: async ({ where, create, update }: { where: { guardianAccountId_studentId: { guardianAccountId: string; studentId: string } }; create: unknown; update: unknown }) => {
        const key = `${where.guardianAccountId_studentId.guardianAccountId}:${where.guardianAccountId_studentId.studentId}`;
        const existing = links.get(key);
        const link = existing ? { ...(existing as object), ...(update as object) } : create;
        links.set(key, link);
        return link;
      },
      findFirst: async () => null,
    },
    $executeRaw: async () => 0,
  };
  const db = { $transaction: async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx) };
  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: db, db },
    "./email.service": {},
    "@/lib/auth/jwt": { signPasswordSetupToken: async () => "test-token" },
    "@/lib/billing/user-capacity": { assertUserRegistrationCapacity: async () => {} },
    "./notification.service": {},
  });

  try {
    const service = await import(`../lib/services/institution-admin.service?guardian-links-${Date.now()}`);
    const base = {
      fullName: "Asha Parent",
      relationship: "Mother",
      phone: "9876543210",
      email: "asha@example.test",
      occupation: "Teacher",
      isVerified: false,
      canAccessPortal: false,
    };
    await service.createGuardian(INSTITUTION_ID, { ...base, studentId: STUDENT_ONE_ID });
    await service.createGuardian(INSTITUTION_ID, { ...base, studentId: STUDENT_TWO_ID });

    assert.equal(guardianCreateCalls, 0);
    assert.equal(links.size, 2);
    assert.ok(links.has(`${GUARDIAN_ID}:${STUDENT_ONE_ID}`));
    assert.ok(links.has(`${GUARDIAN_ID}:${STUDENT_TWO_ID}`));
  } finally {
    restore();
  }
});

test("guardian unlink removes only the selected tenant-scoped student relationship", async () => {
  let guardianWhere: unknown;
  let studentWhere: unknown;
  let linkWhere: unknown;
  const tx = {
    guardianAccount: {
      findFirst: async ({ where }: { where: unknown }) => {
        guardianWhere = where;
        return { id: GUARDIAN_ID, userId: "55555555-5555-4555-8555-555555555555", fullName: "Asha Parent" };
      },
    },
    guardian: { findFirst: async () => null },
    student: {
      findFirst: async ({ where }: { where: unknown }) => {
        studentWhere = where;
        return { id: STUDENT_ONE_ID, fullName: "Student One" };
      },
    },
    guardianLink: {
      deleteMany: async ({ where }: { where: unknown }) => {
        linkWhere = where;
        return { count: 1 };
      },
    },
    user: { findUnique: async () => ({ id: "55555555-5555-4555-8555-555555555555" }) },
    $executeRaw: async () => 0,
  };
  const db = { $transaction: async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx) };
  const restore = mockModules({ "@/lib/db": { __esModule: true, default: db, db } });

  try {
    const service = await import(`../lib/services/institution-admin.service?guardian-unlink-${Date.now()}`);
    const result = await service.unlinkGuardianFromStudent(INSTITUTION_ID, GUARDIAN_ID, STUDENT_ONE_ID);
    assert.equal(result.removedCount, 1);
    assert.deepEqual(guardianWhere, { institutionId: INSTITUTION_ID, OR: [{ id: GUARDIAN_ID }, { userId: GUARDIAN_ID }] });
    assert.deepEqual(studentWhere, { id: STUDENT_ONE_ID, institutionId: INSTITUTION_ID });
    assert.deepEqual(linkWhere, { institutionId: INSTITUTION_ID, guardianAccountId: GUARDIAN_ID, studentId: STUDENT_ONE_ID });
  } finally {
    restore();
  }
});

test("guardian lookup includes institution-scoped legacy Guardian records and linked students", async () => {
  let accountWhere: unknown;
  let accountLinkWhere: unknown;
  let legacyWhere: unknown;
  const legacyGuardian = {
    id: GUARDIAN_ID,
    institutionId: INSTITUTION_ID,
    userId: null,
    guardianUniqueId: "GRD-0001",
    fullName: "Asha Parent",
    relationship: "MOTHER",
    phone: "9876543210",
    alternatePhone: null,
    email: "asha@example.test",
    addressLine: null,
    city: null,
    state: null,
    postalCode: null,
    occupation: "Teacher",
    company: null,
    status: "ACTIVE",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    user: null,
    students: [{
      studentId: STUDENT_ONE_ID,
      relationship: "MOTHER",
      isEmergencyContact: true,
      canPickup: true,
      student: {
        id: STUDENT_ONE_ID,
        fullName: "Student One",
        rollNumber: "R-1",
        admissionNumber: "A-1",
      },
    }],
  };
  const db = {
    guardianAccount: {
      findMany: async ({ where, select }: { where: unknown; select: { guardianLinks: { where: unknown } } }) => {
        accountWhere = where;
        accountLinkWhere = select.guardianLinks.where;
        return [];
      },
    },
    guardian: { findMany: async ({ where }: { where: unknown }) => { legacyWhere = where; return [legacyGuardian]; } },
    platformSetting: { findUnique: async () => null },
  };
  const restore = mockModules({ "@/lib/db": { __esModule: true, default: db, db } });

  try {
    const service = await import(`../lib/services/institution-admin.service?guardian-legacy-read-${Date.now()}`);
    const guardians = await service.getGuardians(INSTITUTION_ID, { includeArchived: true });
    assert.deepEqual(accountWhere, { institutionId: INSTITUTION_ID });
    assert.deepEqual(accountLinkWhere, {
      institutionId: INSTITUTION_ID,
      student: { is: { institutionId: INSTITUTION_ID } },
    });
    assert.deepEqual(legacyWhere, { institutionId: INSTITUTION_ID });
    assert.equal(guardians.length, 1);
    assert.equal(guardians[0].id, GUARDIAN_ID);
    assert.equal(guardians[0].legacyGuardianId, GUARDIAN_ID);
    assert.equal(guardians[0].students[0].studentId, STUDENT_ONE_ID);
  } finally {
    restore();
  }
});
