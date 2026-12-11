import assert from "node:assert/strict";
import Module from "node:module";
import { NextRequest } from "next/server";
import { after, before, test } from "node:test";
import { PERMISSIONS } from "../lib/security/rbac";
import { Suspense } from "react";

const INST_ALPHA = "11111111-1111-4111-8111-111111111111";

type SchemaProfile = "legacy" | "camel" | "snake";
let schemaProfile: SchemaProfile = "legacy";
const capturedSqlCalls: Array<{ sql: string; values: unknown[] }> = [];
const capturedLeaveInclude: unknown[] = [];
const sentNotifications: unknown[] = [];

const authState: {
  institutionId: string;
  userId?: string;
  role: string;
  permissions: string[];
  requiredPermissionSeen?: string;
} = {
  institutionId: INST_ALPHA,
  userId: "warden-1",
  role: "HOSTEL_WARDEN",
  permissions: [PERMISSIONS.HOSTEL_READ, PERMISSIONS.HOSTEL_WRITE],
};

function makeQueryRawFn() {
  return async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = strings.join("?");
    capturedSqlCalls.push({ sql, values });

    if (sql.includes("information_schema.columns")) {
      if (schemaProfile === "camel") {
        return [
          { column_name: "bedId" },
          { column_name: "roomId" },
          { column_name: "status" },
          { column_name: "vacatedDate" },
        ];
      }
      if (schemaProfile === "snake") {
        return [
          { column_name: "bed_id" },
          { column_name: "room_id" },
          { column_name: "status" },
          { column_name: "vacated_date" },
        ];
      }
      return [];
    }

    if (sql.includes("information_schema.tables")) {
      if (schemaProfile === "legacy") return [];
      return [
        { table_name: "hostel_blocks" },
        { table_name: "hostel_rooms" },
        { table_name: "hostel_beds" },
        { table_name: "hostel_leave_requests" },
        { table_name: "hostel_maintenance_tickets" },
        { table_name: "hostel_attendance" },
      ];
    }

    if (sql.includes("COUNT(*) as count")) {
      return [{ count: BigInt(7) }];
    }

    return [];
  };
}

const dbStub: any = {
  $queryRaw: makeQueryRawFn(),
  $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    capturedSqlCalls.push({ sql: strings.join("?"), values });
    return 1;
  },
  $transaction: async (cb: any) =>
    cb({
      ...dbStub,
      approvalRequest: { update: async () => ({ id: "ar-1" }) },
      hostelLeaveRequest: { update: async (args: any) => ({ id: args.where.id, ...args.data }) },
    }),
  platformSetting: { findUnique: async () => null },
  hostelBed: {
    findMany: async () => [
      { id: "bed-1", status: "VACANT", roomId: "r-1" },
      { id: "bed-2", status: "OCCUPIED", roomId: "r-1" },
    ],
  },
  hostelLeaveRequest: {
    findFirst: async (args: any) => {
      capturedLeaveInclude.push(args?.include);
      return {
        id: "leave-1",
        institutionId: INST_ALPHA,
        approvalRequestId: "ar-1",
        leaveType: "OUT_PASS",
        status: "PENDING",
        student: { userId: "student-user-1" },
      };
    },
    findMany: async (args: any) => {
      capturedLeaveInclude.push(args?.include);
      return [];
    },
    count: async () => 0,
  },
  hostelMaintenanceTicket: {
    create: async (args: any) => ({ id: "ticket-1", ...args.data }),
  },
  hostelBlock: { findFirst: async () => ({ id: "block-1" }) },
  hostelRoom: { findFirst: async () => ({ id: "room-1" }) },
  auditLog: { create: async () => ({}) },
};

let isAdminPageAuthorized: any;
let serviceMod: any;
let bedsRoute: any;
let leaveRequestsRoute: any;
let maintenanceRoute: any;

const originalLoad = Reflect.get(Module, "_load");

before(async () => {
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (request === "next/navigation") return { redirect: () => {} };
    if (request === "next/headers") return { cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() };
    if (request === "@/lib/db" || request === "../db") {
      return { __esModule: true, default: dbStub };
    }
    if (request === "@/lib/security/admin-auth") {
      return {
        resolveAdminContext: async (_req: NextRequest, opts?: { requiredPermission?: string }) => {
          authState.requiredPermissionSeen = opts?.requiredPermission;
          if (!authState.permissions.includes(opts?.requiredPermission || "")) {
            const err = new Error("Forbidden");
            err.name = "ForbiddenError";
            throw err;
          }
          return {
            institutionId: authState.institutionId,
            userId: authState.userId,
            userRole: authState.role,
            permissions: authState.permissions,
            isDevFallback: false,
          };
        },
        handleAdminApiError: (err: any) =>
          Response.json({ success: false, error: err.message }, { status: err.name === "ForbiddenError" ? 403 : 500 }),
      };
    }
    if (request === "@/lib/security/support-access") {
      return {
        requireReadReq: async () => {},
        requireWriteReq: async () => {},
      };
    }
    if (request === "./notification.service") {
      return {
        sendNotification: async (p: any) => {
          sentNotifications.push(p);
          return {};
        },
        notifyStudentAndParents: async () => ({}),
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

  ({ isAdminPageAuthorized } = await import("../lib/security/admin-page-guard"));
  serviceMod = await import("../lib/services/institution-admin.service");
  bedsRoute = await import("../app/api/admin/hostel/beds/route");
  leaveRequestsRoute = await import("../app/api/admin/hostel/leave-requests/route");
  maintenanceRoute = await import("../app/api/admin/hostel/maintenance/route");
});

after(() => {
  Reflect.set(Module, "_load", originalLoad);
});

test("HOSTEL_WARDEN RBAC authorizes hostel pages and denies fees/settings/reports", () => {
  const perms = [PERMISSIONS.HOSTEL_READ, PERMISSIONS.HOSTEL_WRITE];
  assert.equal(isAdminPageAuthorized("/admin/hostel", "HOSTEL_WARDEN", perms), true);
  assert.equal(isAdminPageAuthorized("/admin/hostel/blocks", "HOSTEL_WARDEN", perms), true);
  assert.equal(isAdminPageAuthorized("/admin/hostel/attendance", "HOSTEL_WARDEN", perms), true);
  assert.equal(isAdminPageAuthorized("/admin/hostel/leave", "HOSTEL_WARDEN", perms), true);
  assert.equal(isAdminPageAuthorized("/admin/hostel/maintenance", "HOSTEL_WARDEN", perms), true);
  assert.equal(isAdminPageAuthorized("/admin/fees", "HOSTEL_WARDEN", perms), false);
  assert.equal(isAdminPageAuthorized("/admin/settings", "HOSTEL_WARDEN", perms), false);
  assert.equal(isAdminPageAuthorized("/admin", "HOSTEL_WARDEN", perms), false);
  assert.equal(isAdminPageAuthorized("/admin/hostel", "ACCOUNTANT", [PERMISSIONS.FEES_READ]), false);
  const overlappingPermissions = [
    ...perms,
    PERMISSIONS.FEES_READ,
    PERMISSIONS.EXPENSE_READ,
    PERMISSIONS.REPORTS_FINANCE,
    PERMISSIONS.ADMIN_ALL,
  ];
  assert.equal(isAdminPageAuthorized("/admin/expenses", "HOSTEL_WARDEN", overlappingPermissions), false);
  assert.equal(isAdminPageAuthorized("/admin/fees", "HOSTEL_WARDEN", overlappingPermissions), false);
  assert.equal(isAdminPageAuthorized("/admin/settings", "HOSTEL_WARDEN", overlappingPermissions), false);
  assert.equal(isAdminPageAuthorized("/admin/hostel", "HOSTEL_WARDEN", overlappingPermissions), true);
  assert.equal(isAdminPageAuthorized("/admin/hostel-archive", "HOSTEL_WARDEN", overlappingPermissions), false);
});

test("hostel dashboard returns its instant shell before request-time auth and data resolve", async () => {
  const { default: HostelPage } = await import("../app/admin/hostel/page");
  const shell = HostelPage();
  assert.equal(shell instanceof Promise, false);
  assert.equal(shell.type, Suspense);
  assert.equal(typeof shell.props.fallback, "object");
  assert.equal(shell.props.children.type.name, "HostelDashboardData");
});

test("Warden hostel tabs exclude the Institution Admin team assignment section", async () => {
  const { getHostelTabsForRole } = await import("../app/admin/hostel/HostelDashboardContent");
  assert.equal(getHostelTabsForRole("HOSTEL_WARDEN").includes("team"), false);
  assert.equal(getHostelTabsForRole("INSTITUTION_ADMIN").includes("team"), true);
  assert.equal(getHostelTabsForRole("ACCOUNTANT").includes("team"), false);
});

test("detectHostelSchemaCapabilities handles legacy, camelCase, and snake_case DB schemas", async () => {
  schemaProfile = "legacy";
  serviceMod.resetHostelSchemaCapabilitiesForTests();
  const legacyCaps = await serviceMod.detectHostelSchemaCapabilities(dbStub);
  assert.deepEqual(legacyCaps, {
    hostelAllocationExtended: false,
    hostelInfrastructureTables: false,
    hostelLeaveTables: false,
    hostelMaintenanceTables: false,
    hostelAttendanceTables: false,
  });

  schemaProfile = "camel";
  serviceMod.resetHostelSchemaCapabilitiesForTests();
  const camelCaps = await serviceMod.detectHostelSchemaCapabilities(dbStub);
  assert.equal(camelCaps.hostelAllocationExtended, true);
  assert.equal(camelCaps.hostelInfrastructureTables, true);

  schemaProfile = "snake";
  serviceMod.resetHostelSchemaCapabilitiesForTests();
  const snakeCaps = await serviceMod.detectHostelSchemaCapabilities(dbStub);
  assert.equal(snakeCaps.hostelAllocationExtended, true);
});

test("legacy schema fallbacks use parameterized SQL and avoid runtime crashes", async () => {
  schemaProfile = "legacy";
  serviceMod.resetHostelSchemaCapabilitiesForTests();
  capturedSqlCalls.length = 0;

  const stats = await serviceMod.getHostelDashboardStats(INST_ALPHA);
  assert.equal(stats.totalResidents, 7);
  assert.equal(stats.totalBlocks, 0);

  const blocks = await serviceMod.getHostelBlocks(INST_ALPHA);
  assert.deepEqual(blocks, []);

  const allocSqlCall = capturedSqlCalls.find((c) => c.sql.includes("FROM \"hostel_allocations\""));
  assert.ok(allocSqlCall);
  assert.ok(allocSqlCall.values.includes(INST_ALPHA));
});

test("getHostelLeaveRequests omits invalid approvedBy relation and reviewHostelLeaveRequest notifies student user", async () => {
  schemaProfile = "camel";
  serviceMod.resetHostelSchemaCapabilitiesForTests();
  capturedLeaveInclude.length = 0;
  sentNotifications.length = 0;

  await serviceMod.getHostelLeaveRequests(INST_ALPHA, { status: "PENDING" });
  const listInclude = capturedLeaveInclude[0] as Record<string, unknown>;
  assert.equal("approvedBy" in listInclude, false);

  await serviceMod.reviewHostelLeaveRequest(INST_ALPHA, "leave-1", {
    status: "APPROVED",
    adminUserId: "warden-1",
    adminRemarks: "Safe travels",
  });
  const reviewInclude = capturedLeaveInclude[1] as Record<string, unknown>;
  assert.ok("student" in reviewInclude);
  assert.equal(sentNotifications.length, 1);
});

test("hostel API routes enforce HOSTEL permissions, userId requirement, and status filter", async () => {
  schemaProfile = "camel";
  serviceMod.resetHostelSchemaCapabilitiesForTests();
  authState.permissions = [PERMISSIONS.HOSTEL_READ, PERMISSIONS.HOSTEL_WRITE];
  authState.userId = "warden-1";

  const bedsReq = new NextRequest("http://localhost/api/admin/hostel/beds?status=OCCUPIED");
  const bedsRes = await bedsRoute.GET(bedsReq);
  assert.equal(bedsRes.status, 200);
  const bedsBody = await bedsRes.json();
  assert.equal(bedsBody.data.length, 1);
  assert.equal(bedsBody.data[0].id, "bed-2");
  assert.equal(authState.requiredPermissionSeen, PERMISSIONS.HOSTEL_READ);

  // Missing userId is rejected cleanly with 401 instead of unsafe cast
  authState.userId = undefined;
  const leavePutRes = await leaveRequestsRoute.PUT(
    new NextRequest("http://localhost/api/admin/hostel/leave-requests", {
      method: "PUT",
      body: JSON.stringify({ leaveRequestId: "leave-1", status: "APPROVED" }),
    })
  );
  assert.equal(leavePutRes.status, 401);

  const maintPostRes = await maintenanceRoute.POST(
    new NextRequest("http://localhost/api/admin/hostel/maintenance", {
      method: "POST",
      body: JSON.stringify({ title: "Tap leak", description: "Fix tap", category: "PLUMBING" }),
    })
  );
  assert.equal(maintPostRes.status, 401);
});
