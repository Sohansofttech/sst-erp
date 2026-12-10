import assert from "node:assert/strict";
import Module from "node:module";
import { test, before, after } from "node:test";

const INST = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
type Mode = "create" | "create-existing" | "vacate" | "transfer" | "delete";

let mode: Mode = "create";
let notifyThrows = false;
const notifications: any[] = [];

function makeSqlStub() {
  return async (strings: TemplateStringsArray) => {
    const sql = strings.join("?");
    if (sql.includes("information_schema")) return [];
    if (sql.includes("FROM \"students\"")) return [{ id: "s1", fullName: "Student One" }];
    if (sql.includes("AND \"studentId\" =") && sql.includes("SELECT id FROM")) {
      return mode === "create-existing" ? [{ id: "a0" }] : [];
    }
    if (sql.includes("\"bedNumber\" =") && sql.includes("SELECT id FROM")) {
      return [];
    }
    if (sql.includes("FROM \"hostel_allocations\"")) {
      if (mode === "transfer" && sql.includes("ORDER BY")) {
        return [{ id: "a1", institutionId: INST, studentId: "s1", hostelName: "New", roomNumber: "2", bedNumber: "2" }];
      }
      if (mode === "transfer") {
        return [{ id: "a1", institutionId: INST, studentId: "s1", hostelName: "Old", roomNumber: "1", bedNumber: "1" }];
      }
      return [{ id: "a1", institutionId: INST, studentId: "s1", hostelName: "H", roomNumber: "1", bedNumber: "1", wardenName: "W", wardenContact: "0" }];
    }
    return [];
  };
}

function makeTx() {
  return {
    auditLog: { create: async () => ({}) },
    user: { findUnique: async () => ({ id: "u1" }) },
    $executeRaw: async () => 1,
    $queryRaw: makeSqlStub(),
  };
}

const dbStub: any = {
  $transaction: async (cb: any) => cb(makeTx()),
  $executeRaw: async () => 1,
  $queryRaw: makeSqlStub(),
  platformSetting: { findUnique: async () => null },
};

let mod: any;
const originalLoad = Reflect.get(Module, "_load");
before(async () => {
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "@/lib/db" || request === "../db") return { __esModule: true, default: dbStub };
    if (request === "./notification.service") {
      return {
        sendNotification: async () => ({}),
        notifyStudentAndParents: async (p: any) => {
          if (notifyThrows) throw new Error("provider down");
          notifications.push(p);
          return {};
        },
        notifyAdmissionApplicant: async () => true,
        notifyTransportAssignment: async () => ({}),
        notifySubjectAllocation: async () => ({}),
      };
    }
    if (request.includes("email.service")) {
      return {
        sendAnnouncementNotification: async () => ({}),
        sendPasswordSetupInvitation: async () => ({}),
        sendRoleCredentialInvitation: async () => ({}),
        getAppBaseUrl: () => "https://ssterp.in",
        getRolePortalLoginUrl: () => "https://ssterp.in",
      };
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });
  mod = await import("../lib/services/institution-admin.service");
});
after(() => {
  Reflect.set(Module, "_load", originalLoad);
});

function reset(m: Mode) {
  mode = m;
  notifyThrows = false;
  notifications.length = 0;
}

const alloc = { studentId: "s1", hostelName: "H", roomNumber: "1", bedNumber: "1", wardenName: "W", wardenContact: "0" };

test("successful allocation notifies the correct student in the institution", async () => {
  reset("create");
  const res = await mod.createHostelAllocation(INST, alloc);
  assert.equal(res.studentId, "s1");
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].institutionId, INST);
  assert.deepEqual(notifications[0].studentIds, ["s1"]);
  assert.match(notifications[0].message, /H.*Room 1.*Bed 1/);
});

test("failed allocation sends no notification", async () => {
  reset("create-existing");
  await assert.rejects(() => mod.createHostelAllocation(INST, alloc));
  assert.equal(notifications.length, 0);
});

test("notification failure does not undo a committed allocation", async () => {
  reset("create");
  notifyThrows = true;
  const res = await mod.createHostelAllocation(INST, alloc);
  assert.equal(res.studentId, "s1");
});

test("vacating a bed notifies the student", async () => {
  reset("vacate");
  const res = await mod.vacateHostelBed(INST, "a1");
  assert.equal(res.success, true);
  assert.equal(notifications.length, 1);
  assert.deepEqual(notifications[0].studentIds, ["s1"]);
});

test("transfer notifies the student of the new room", async () => {
  reset("transfer");
  const res = await mod.transferHostelAllocation(INST, "a1", { hostelName: "New", roomNumber: "2", bedNumber: "2" });
  assert.equal(res.studentId, "s1");
  assert.equal(notifications.length, 1);
  assert.match(notifications[0].message, /New.*Room 2.*Bed 2/);
});

test("deleting an allocation notifies the student", async () => {
  reset("delete");
  const res = await mod.deleteHostelAllocation(INST, "a1");
  assert.equal(res.success, true);
  assert.equal(notifications.length, 1);
});