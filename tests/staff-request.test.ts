import assert from "node:assert/strict";
import Module from "node:module";
import { test, before, after } from "node:test";
import { ForbiddenError } from "../lib/auth/errors";

const INST = "11111111-1111-1111-1111-111111111111";

type Mode = "success" | "cross-institution" | "duplicate-employee" | "p2002" | "db-failure" | "unauthorized";

let mode: Mode = "success";
let createdInstitutionId: string | null = null;

function makeTx() {
  return {
    user: {
      findFirst: async () => {
        if (mode === "cross-institution") return { id: "u0", institutionId: "other-inst" };
        return null;
      },
      create: async ({ data }: any) => {
        if (mode === "db-failure") throw new Error("unexpected failure");
        return { id: "u1", ...data };
      },
      update: async ({ data }: any) => ({ id: "u1", ...data }),
      findUnique: async () => ({ id: "u1" }),
      count: async () => 0,
    },
    teacher: {
      findFirst: async () => (mode === "duplicate-employee" ? { id: "t0" } : null),
      create: async ({ data }: any) => {
        if (mode === "p2002") {
          const err: any = new Error("Unique constraint failed");
          err.code = "P2002";
          throw err;
        }
        return { id: "t1", ...data };
      },
    },
    userRoleAssignment: { deleteMany: async () => ({ count: 0 }), createMany: async () => ({ count: 0 }) },
    institutionSubscription: { findFirst: async () => ({ plan: { maxUsers: null } }) },
    $queryRaw: async () => [{ id: INST }],
    $executeRaw: async () => {},
  };
}

const dbStub: any = {
  $transaction: async (cb: any) => cb(makeTx()),
  user: { update: async () => ({ id: "u1" }), findUnique: async () => ({ name: "Inst" }) },
  institution: { findUnique: async () => ({ name: "Inst", slug: "inst" }) },
  notification: { create: async () => ({}) },
};

const originalLoad = Reflect.get(Module, "_load");
Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
  if (request === "@/lib/db") return { __esModule: true, default: dbStub };
  if (request === "@/lib/security/admin-auth") {
    return {
      resolveAdminContext: async () => {
        if (mode === "unauthorized") throw new ForbiddenError("Access denied.");
        createdInstitutionId = INST;
        return { institutionId: INST, userId: "admin-1" };
      },
      handleAdminApiError: (e: any) => ({ error: e?.message || "error" }),
    };
  }
  if (request === "@/lib/security/support-access") {
    return { requireReadReq: async () => {}, requireWriteReq: async () => {} };
  }
  if (request.includes("email.service")) {
    return {
      sendRoleCredentialInvitation: async () => ({ success: false, error: "simulated" }),
      getAppBaseUrl: () => "https://ssterp.in",
      getRolePortalLoginUrl: () => "https://ssterp.in",
    };
  }
  if (request.includes("auth/jwt")) return { signPasswordSetupToken: async () => "tok" };
  return Reflect.apply(originalLoad, this, [request, ...args]);
});

let mod: any;
before(async () => {
  mod = await import("../app/api/admin/staff/route");
});
const body = { fullName: "Jane Doe", email: "jane@example.test", role: "TEACHER", employeeId: "EMP-1" };
const req = { json: async () => body } as any;

function reset() {
  mode = "success";
  createdInstitutionId = null;
}

test("successful staff request derives institution from context", async () => {
  reset();
  const res = await mod.POST(req);
  const json = await res.json();
  assert.equal(res.status, 200);
  assert.equal(json.success, true);
  assert.equal(createdInstitutionId, INST);
});

test("missing required input returns 400", async () => {
  reset();
  const res = await mod.POST({ json: async () => ({ email: "x@y.test", role: "TEACHER" }) } as any);
  assert.equal(res.status, 400);
});

test("unauthorized access is rejected with 403", async () => {
  reset();
  mode = "unauthorized";
  const res = await mod.POST(req);
  assert.equal(res.status, 403);
});

test("cross-institution email returns a clear 409", async () => {
  reset();
  mode = "cross-institution";
  const res = await mod.POST(req);
  const json = await res.json();
  assert.equal(res.status, 409);
  assert.match(json.error, /another institution/i);
});

test("duplicate employee ID returns a clear 409", async () => {
  reset();
  mode = "duplicate-employee";
  const res = await mod.POST(req);
  const json = await res.json();
  assert.equal(res.status, 409);
  assert.match(json.error, /already in use/i);
});

test("unique-constraint failure maps to a safe 409", async () => {
  reset();
  mode = "p2002";
  const res = await mod.POST(req);
  const json = await res.json();
  assert.equal(res.status, 409);
  assert.match(json.error, /already exists/i);
});

test("unexpected database failure stays a generic 500 without leaking details", async () => {
  reset();
  mode = "db-failure";
  const res = await mod.POST(req);
  const json = await res.json();
  assert.equal(res.status, 500);
  assert.equal(json.error, "Failed to process staff request.");
});

after(() => {
  Reflect.set(Module, "_load", originalLoad);
});