import assert from "node:assert/strict";
import Module from "node:module";
import { NextRequest } from "next/server";
import { after, before, test } from "node:test";
import { PERMISSIONS } from "../lib/security/rbac";

const LEGACY_INST = "inst_apex";

const dbState = {
  hostelBlocksInstalled: false,
  roleQueryCalled: false,
  auditInserts: [] as string[],
  users: [
    {
      id: "usr_warden_pending",
      fullName: "Pending Warden",
      email: "pending.warden@apex.edu",
      role: "HOSTEL_WARDEN",
      status: "INACTIVE",
      isActive: false,
      createdAt: new Date("2026-12-14T10:00:00Z"),
    },
    {
      id: "usr_staff_active",
      fullName: "Active Staff",
      email: "staff.active@apex.edu",
      role: "STAFF",
      status: "ACTIVE",
      isActive: true,
      createdAt: new Date("2026-12-14T09:00:00Z"),
    },
  ],
  auditLogs: [
    {
      id: "audit-1",
      action: "HOSTEL_WARDEN_ASSIGNED",
      entityType: "HOSTEL_BLOCK",
      entityId: "block-1",
      userId: "usr_staff_active",
      actorUserId: "usr_admin",
      oldValuesJson: "{}",
      newValuesJson: JSON.stringify({ blockName: "Kaveri Block" }),
      createdAt: new Date("2026-12-14T09:30:00Z"),
    },
  ],
};

const dbStub: any = {
  $queryRaw: async (strings: TemplateStringsArray) => {
    const sql = strings.join("?");
    if (sql.includes("information_schema.columns")) return [];
    if (sql.includes("information_schema.tables")) {
      return dbState.hostelBlocksInstalled
        ? [{ table_name: "hostel_blocks" }, { table_name: "hostel_rooms" }, { table_name: "hostel_beds" }]
        : [];
    }
    if (sql.includes("FROM audit_logs")) {
      return dbState.auditLogs;
    }
    return [];
  },
  hostelBlock: {
    findMany: async () => {
      if (!dbState.hostelBlocksInstalled) {
        const err: any = new Error("hostel_blocks missing");
        err.code = "P2021";
        throw err;
      }
      return [];
    },
  },
  user: {
    findMany: async (args: any) => {
      if (args?.where?.id?.in) {
        return dbState.users.filter((u) => args.where.id.in.includes(u.id));
      }
      return dbState.users;
    },
  },
  userRoleAssignment: {
    findMany: async () => {
      dbState.roleQueryCalled = true;
      const err: any = new Error("invalid input syntax for type uuid");
      err.code = "P2023";
      throw err;
    },
  },
};

let wardensRoute: any;
let originalLoad: any;

before(async () => {
  originalLoad = Reflect.get(Module, "_load");
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (request === "@/lib/db" || request === "../db") return { __esModule: true, default: dbStub };
    if (request === "@/lib/security/admin-auth") {
      return {
        resolveAdminContext: async () => ({
          institutionId: LEGACY_INST,
          userId: "usr_admin",
          userRole: "INSTITUTION_ADMIN",
          permissions: [PERMISSIONS.ADMIN_ALL],
          isDevFallback: false,
        }),
        handleAdminApiError: (error: unknown) =>
          Response.json(
            {
              success: false,
              error: error instanceof Error ? error.message : "An unexpected error occurred in Institution Admin portal.",
            },
            { status: 500 },
          ),
      };
    }
    if (request === "@/lib/security/support-access") {
      return { requireReadReq: async () => {}, requireWriteReq: async () => {} };
    }
    if (request.includes("email.service")) {
      return {
        sendAnnouncementNotification: async () => ({}),
        sendPasswordSetupInvitation: async () => ({}),
        sendRoleCredentialInvitation: async () => ({}),
        getAppBaseUrl: () => "https://ssterp.in",
        getRolePortalLoginUrl: () => "https://ssterp.in/admin/login",
      };
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });

  wardensRoute = await import("../app/api/admin/hostel/wardens/route");
});

after(() => {
  Reflect.set(Module, "_load", originalLoad);
});

test("GET /api/admin/hostel/wardens handles legacy non-UUID institutionId, missing hostel_blocks, pending Wardens, and history without generic 500", async () => {
  dbState.hostelBlocksInstalled = false;
  dbState.roleQueryCalled = false;

  const response = await wardensRoute.GET(new NextRequest("http://localhost/api/admin/hostel/wardens"));
  assert.equal(response.status, 200);
  const json = await response.json();

  assert.equal(json.success, true);
  assert.equal(dbState.roleQueryCalled, false);
  assert.equal(json.data.infrastructureReady, false);
  assert.deepEqual(json.data.blocks, []);

  assert.equal(json.data.eligibleStaff.length, 1);
  assert.equal(json.data.eligibleStaff[0].id, "usr_staff_active");

  assert.equal(json.data.pendingWardens.length, 1);
  assert.equal(json.data.pendingWardens[0].id, "usr_warden_pending");
  assert.equal(json.data.pendingWardens[0].status, "INACTIVE");

  assert.equal(json.data.assignmentHistory.length, 1);
  assert.equal(json.data.assignmentHistory[0].action, "HOSTEL_WARDEN_ASSIGNED");
  assert.equal(json.data.assignmentHistory[0].blockName, "Kaveri Block");
  assert.equal(json.data.assignmentHistory[0].wardenName, "Active Staff");
});
