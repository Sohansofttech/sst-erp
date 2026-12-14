import assert from "node:assert/strict";
import Module from "node:module";
import { NextRequest } from "next/server";
import { after, before, beforeEach, test } from "node:test";
import { getDefaultPermissionsForRole, getRoleLandingRoute, PERMISSIONS } from "../lib/security/rbac";
import { portalRoleAllows } from "../lib/auth/portal-roles";
import { resolvePostSetupLoginRedirect } from "../lib/security/onboarding-redirect";

const INSTITUTION_A = "11111111-1111-4111-8111-111111111111";
const INSTITUTION_B = "22222222-2222-4222-8222-222222222222";
const ADMIN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BLOCK_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const STAFF_ONE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const STAFF_TWO = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const FOREIGN_STAFF = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

const state = {
  role: "ADMIN",
  permissions: [PERMISSIONS.ADMIN_ALL] as string[],
  institutionId: INSTITUTION_A,
  users: new Map<string, any>(),
  blocks: new Map<string, any>(),
  roleAssignments: [] as Array<{ userId: string; institutionId: string }>,
  audit: [] as Array<any>,
  createdAccounts: [] as Array<any>,
  missingHostelTables: false,
};

function resetState() {
  state.role = "ADMIN";
  state.permissions = [PERMISSIONS.ADMIN_ALL];
  state.institutionId = INSTITUTION_A;
  state.users = new Map([
    [ADMIN_ID, { id: ADMIN_ID, institutionId: INSTITUTION_A, role: "ADMIN", isActive: true, status: "ACTIVE" }],
    [STAFF_ONE, { id: STAFF_ONE, institutionId: INSTITUTION_A, role: "STAFF", fullName: "Staff One", email: "staff.one@example.edu", isActive: true, status: "ACTIVE" }],
    [STAFF_TWO, { id: STAFF_TWO, institutionId: INSTITUTION_A, role: "STAFF", fullName: "Staff Two", email: "staff.two@example.edu", isActive: true, status: "ACTIVE" }],
    [FOREIGN_STAFF, { id: FOREIGN_STAFF, institutionId: INSTITUTION_B, role: "STAFF", fullName: "Foreign Staff", email: "foreign@example.edu", isActive: true, status: "ACTIVE" }],
  ]);
  state.blocks = new Map([[BLOCK_ID, { id: BLOCK_ID, institutionId: INSTITUTION_A, name: "North Hostel", type: "BOYS", wardenUserId: null }]]);
  state.roleAssignments = [];
  state.audit = [];
  state.createdAccounts = [];
  state.missingHostelTables = false;
}

function matches(value: any, where: any): boolean {
  return Object.entries(where || {}).every(([key, expected]) => {
    const actual = value[key];
    if (expected && typeof expected === "object" && "in" in expected) {
      return (expected as { in: unknown[] }).in.includes(actual);
    }
    if (expected && typeof expected === "object" && "notIn" in expected) {
      return !(expected as { notIn: unknown[] }).notIn.includes(actual);
    }
    return actual === expected;
  });
}

const dbStub: any = {
  $transaction: async (callback: (tx: any) => Promise<any>) => callback(dbStub),
  hostelBlock: {
    findMany: async ({ where }: any) => {
      if (state.missingHostelTables) throw Object.assign(new Error("Hostel table missing"), { code: "P2021" });
      return [...state.blocks.values()].filter((block) => matches(block, where));
    },
    findFirst: async ({ where }: any) => {
      const block = [...state.blocks.values()].find((candidate) => matches(candidate, where));
      return block ? { ...block } : null;
    },
    updateMany: async ({ where, data }: any) => {
      const block = [...state.blocks.values()].find((candidate) => matches(candidate, where));
      if (!block) return { count: 0 };
      Object.assign(block, data);
      return { count: 1 };
    },
    count: async ({ where }: any) => [...state.blocks.values()].filter((block) => matches(block, where)).length,
  },
  user: {
    findMany: async ({ where }: any) => [...state.users.values()].filter((user) => matches(user, where)),
    findFirst: async ({ where }: any) => {
      const user = [...state.users.values()].find((candidate) => matches(candidate, where));
      return user ? { ...user } : null;
    },
    updateMany: async ({ where, data }: any) => {
      const user = [...state.users.values()].find((candidate) => matches(candidate, where));
      if (!user) return { count: 0 };
      Object.assign(user, data);
      return { count: 1 };
    },
  },
  userRoleAssignment: {
    findMany: async ({ where }: any) => state.roleAssignments.filter((assignment) => matches(assignment, where)),
    count: async ({ where }: any) => state.roleAssignments.filter((assignment) => matches(assignment, where)).length,
  },
  auditLog: {
    create: async ({ data }: any) => {
      state.audit.push({ ...data, createdAt: new Date() });
      return data;
    },
    findMany: async ({ where }: any) => state.audit.filter((entry) => matches(entry, where)),
  },
};

const auth = {
  resolveAdminContext: async (_req: NextRequest, options: { requiredPermission?: string }) => {
    if (!state.permissions.includes(options.requiredPermission || "")) {
      const error = new Error("Forbidden");
      error.name = "ForbiddenError";
      throw error;
    }
    return {
      institutionId: state.institutionId,
      userId: ADMIN_ID,
      userRole: state.role,
      permissions: state.permissions,
      isDevFallback: false,
    };
  },
  handleAdminApiError: (error: Error) => Response.json(
    { success: false, error: error.message },
    { status: error.name === "ForbiddenError" ? 403 : 500 },
  ),
};

const originalLoad = Reflect.get(Module, "_load");
let assignmentRoute: typeof import("../app/api/admin/hostel/wardens/route");
let mockedCreateStaffCalls: Array<{ institutionId: string; data: any }> = [];

before(async () => {
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "@/lib/db") return { __esModule: true, default: dbStub };
    if (request === "@/lib/services/institution-admin.service") {
      return {
        createStaff: async (institutionId: string, data: any) => {
          mockedCreateStaffCalls.push({ institutionId, data });
          const user = {
            id: "new-warden-user",
            institutionId,
            fullName: data.fullName,
            email: data.email,
            role: data.role,
            isActive: false,
            passwordHash: "must-not-be-returned",
          };
          state.createdAccounts.push(user);
          return { ...user, user, invitationSent: true, invitationError: null };
        },
      };
    }
    if (request === "@/lib/security/admin-auth") return auth;
    if (request === "@/lib/security/support-access") {
      return { requireReadReq: async () => {}, requireWriteReq: async () => {} };
    }
    if (request === "@/lib/security/rbac-server") {
      return {
        resolveUserPermissionsFromDb: async (_userId: string, _institutionId: string, role: string) => ({
          assignedRoles: [role],
          permissions: getDefaultPermissionsForRole(role),
        }),
      };
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });
  assignmentRoute = await import("../app/api/admin/hostel/wardens/route");
});

after(() => Reflect.set(Module, "_load", originalLoad));
beforeEach(() => { resetState(); mockedCreateStaffCalls = []; });

function putRequest(body: Record<string, string>) {
  return new NextRequest("http://localhost/api/admin/hostel/wardens", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function postRequest(body: Record<string, string>) {
  return new NextRequest("http://localhost/api/admin/hostel/wardens", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("Institution Admin assigns, reassigns, and removes Wardens with role and audit updates", async () => {
  const assigned = await assignmentRoute.PUT(putRequest({ blockId: BLOCK_ID, wardenUserId: STAFF_ONE }));
  assert.equal(assigned.status, 200);
  assert.equal(state.users.get(STAFF_ONE).role, "HOSTEL_WARDEN");
  assert.equal(state.blocks.get(BLOCK_ID).wardenUserId, STAFF_ONE);
  assert.equal(state.audit[0].action, "HOSTEL_WARDEN_ASSIGNED");

  const duplicate = await assignmentRoute.PUT(putRequest({ blockId: BLOCK_ID, wardenUserId: STAFF_ONE }));
  assert.equal(duplicate.status, 409);

  const reassigned = await assignmentRoute.PUT(putRequest({ blockId: BLOCK_ID, wardenUserId: STAFF_TWO }));
  assert.equal(reassigned.status, 200);
  assert.equal(state.users.get(STAFF_ONE).role, "STAFF");
  assert.equal(state.users.get(STAFF_TWO).role, "HOSTEL_WARDEN");
  assert.equal(state.blocks.get(BLOCK_ID).wardenUserId, STAFF_TWO);
  assert.equal(state.audit.at(-1).action, "HOSTEL_WARDEN_REASSIGNED");

  const removed = await assignmentRoute.DELETE(new NextRequest(
    `http://localhost/api/admin/hostel/wardens?blockId=${BLOCK_ID}`,
    { method: "DELETE" },
  ));
  assert.equal(removed.status, 200);
  assert.equal(state.blocks.get(BLOCK_ID).wardenUserId, null);
  assert.equal(state.users.get(STAFF_TWO).role, "STAFF");
  assert.equal(state.audit.at(-1).action, "HOSTEL_WARDEN_REMOVED");
});

test("Warden assignment rejects cross-institution, ineligible, and role-assigned staff", async () => {
  const foreign = await assignmentRoute.PUT(putRequest({ blockId: BLOCK_ID, wardenUserId: FOREIGN_STAFF }));
  assert.equal(foreign.status, 400);
  assert.equal(state.blocks.get(BLOCK_ID).wardenUserId, null);

  state.roleAssignments.push({ userId: STAFF_ONE, institutionId: INSTITUTION_A });
  const conflictingRole = await assignmentRoute.PUT(putRequest({ blockId: BLOCK_ID, wardenUserId: STAFF_ONE }));
  assert.equal(conflictingRole.status, 409);
  assert.equal(state.users.get(STAFF_ONE).role, "STAFF");
});

test("assignment roster is institution-scoped and lists only eligible active staff", async () => {
  state.blocks.set("99999999-9999-4999-8999-999999999999", {
    id: "99999999-9999-4999-8999-999999999999",
    institutionId: INSTITUTION_B,
    name: "Foreign Hostel",
    type: "GIRLS",
    wardenUserId: FOREIGN_STAFF,
  });
  state.roleAssignments.push({ userId: STAFF_TWO, institutionId: INSTITUTION_A });

  const response = await assignmentRoute.GET(new NextRequest("http://localhost/api/admin/hostel/wardens"));
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(json.data.blocks.map((block: any) => block.id), [BLOCK_ID]);
  assert.deepEqual(json.data.eligibleStaff.map((member: any) => member.id), [STAFF_ONE]);
});

test("department admin provisions a Warden account through the existing secure invitation flow", async () => {
  const response = await assignmentRoute.POST(postRequest({
    fullName: "New Warden",
    email: "new.warden@example.edu",
    phone: "+91 98765 43210",
  }));
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.equal(json.data.role, "HOSTEL_WARDEN");
  assert.equal(json.data.isActive, false);
  assert.equal(json.data.invitationSent, true);
  assert.equal("passwordHash" in json.data, false);
  assert.equal(mockedCreateStaffCalls[0].institutionId, INSTITUTION_A);
  assert.equal(mockedCreateStaffCalls[0].data.role, "HOSTEL_WARDEN");
  assert.equal(mockedCreateStaffCalls[0].data.requireNewUser, true);
});

test("duplicate accounts are not recreated or modified", async () => {
  const response = await assignmentRoute.POST(postRequest({
    fullName: "Existing Staff",
    email: "staff.one@example.edu",
  }));
  const json = await response.json();
  assert.equal(response.status, 409);
  assert.match(json.error, /Assign the existing eligible staff/);
  assert.equal(mockedCreateStaffCalls.length, 0);
  assert.equal(state.users.get(STAFF_ONE).role, "STAFF");
});

test("Warden role cannot provision accounts and missing Hostel tables return a clear service error", async () => {
  state.role = "HOSTEL_WARDEN";
  state.permissions = [PERMISSIONS.HOSTEL_READ, PERMISSIONS.HOSTEL_WRITE];
  const denied = await assignmentRoute.POST(postRequest({ fullName: "Blocked", email: "blocked@example.edu" }));
  assert.equal(denied.status, 403);
  assert.equal(mockedCreateStaffCalls.length, 0);

  resetState();
  state.missingHostelTables = true;
  const missingSchema = await assignmentRoute.GET(new NextRequest("http://localhost/api/admin/hostel/wardens"));
  const missingBody = await missingSchema.json();
  assert.equal(missingSchema.status, 503);
  assert.match(missingBody.error, /required Hostel database tables/);
});

test("an institution with no configured blocks receives an empty block list", async () => {
  state.blocks.clear();
  const response = await assignmentRoute.GET(new NextRequest("http://localhost/api/admin/hostel/wardens"));
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(json.data.blocks, []);
});

test("an institution without eligible active staff gets an empty eligible list, not a server error", async () => {
  state.users.get(STAFF_ONE).isActive = false;
  state.users.get(STAFF_TWO).status = "INACTIVE";
  const response = await assignmentRoute.GET(new NextRequest("http://localhost/api/admin/hostel/wardens"));
  const json = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(json.data.eligibleStaff, []);
});

test("Warden password setup and login retain the separate Warden portal route and role boundary", () => {
  assert.equal(resolvePostSetupLoginRedirect("HOSTEL_WARDEN"), "/admin/login");
  assert.equal(portalRoleAllows("ADMIN", "HOSTEL_WARDEN"), true);
  assert.equal(portalRoleAllows("HOSTEL_WARDEN", "ADMIN"), false);
  assert.equal(getRoleLandingRoute("HOSTEL_WARDEN"), "/admin/hostel");
});

test("only Institution Admins can list or change Warden assignments", async () => {
  state.role = "HOSTEL_WARDEN";
  state.permissions = [PERMISSIONS.HOSTEL_READ, PERMISSIONS.HOSTEL_WRITE];
  const response = await assignmentRoute.PUT(putRequest({ blockId: BLOCK_ID, wardenUserId: STAFF_ONE }));
  assert.equal(response.status, 403);
  assert.equal(state.blocks.get(BLOCK_ID).wardenUserId, null);
});
