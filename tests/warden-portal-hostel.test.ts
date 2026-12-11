import assert from "node:assert/strict";
import Module from "node:module";
import { NextRequest } from "next/server";
import { after, before, test } from "node:test";
import { PERMISSIONS } from "../lib/security/rbac";

const INST_ALPHA = "11111111-1111-4111-8111-111111111111";

type SchemaProfile = "legacy" | "camel" | "snake";
let schemaProfile: SchemaProfile = "legacy";
const capturedSqlCalls: Array<{ sql: string; values: unknown[] }> = [];
const capturedLeaveInclude: unknown[] = [];
const sentNotifications: unknown[] = [];
let wardenLookupArgs: any = null;
let wardenEligible = true;
let hostelBlockState: any = {
  id: "block-1",
  institutionId: INST_ALPHA,
  name: "North Wing",
  type: "BOYS",
  address: "12 Campus Road",
  phone: "555-0100",
  wardenUserId: null,
};
let hostelRoomsForDeletion: Array<{ id: string; blockId: string; roomNumber: string }> = [];
let hostelBedsForDeletion: Array<{ id: string; roomId: string; bedNumber: string; status: string }> | null = null;
let hostelAllocationsForDeletion: Array<{ id: string; status: string; roomId: string; bedId: string }> = [];
let maintenanceTicketsForDeletion: Array<{ id: string; status: string }> = [];
let deletedHostelBlockIds: string[] = [];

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
  user: {
    findFirst: async (args: any) => {
      wardenLookupArgs = args;
      return wardenEligible
        ? { id: args.where.id, institutionId: args.where.institutionId, role: "HOSTEL_WARDEN", status: "ACTIVE", isActive: true }
        : null;
    },
  },
  hostelBed: {
    findMany: async (args: any) => (hostelBedsForDeletion ?? [
      { id: "bed-1", status: "VACANT", roomId: "r-1", bedNumber: "Bed 1" },
      { id: "bed-2", status: "OCCUPIED", roomId: "r-1", bedNumber: "Bed 2" },
    ]).filter((bed) => !args.where?.roomId?.in || args.where.roomId.in.includes(bed.roomId)),
    findFirst: async () => null,
    update: async (args: any) => ({ id: args.where.id, ...args.data }),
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
    findMany: async () => maintenanceTicketsForDeletion,
  },
  hostelAllocation: { findMany: async () => hostelAllocationsForDeletion },
  hostelBlock: {
    findFirst: async (args: any) =>
      args.where.institutionId === hostelBlockState.institutionId && args.where.id === hostelBlockState.id
        ? { ...hostelBlockState }
        : null,
    create: async (args: any) => ({ id: "block-created", ...args.data }),
    delete: async (args: any) => {
      deletedHostelBlockIds.push(args.where.id);
      return { id: args.where.id };
    },
    update: async (args: any) => {
      for (const [key, value] of Object.entries(args.data)) {
        if (value !== undefined) hostelBlockState[key] = value;
      }
      return { ...hostelBlockState };
    },
  },
  hostelRoom: {
    findFirst: async () => ({ id: "room-1", blockId: "block-1", roomNumber: "101" }),
    findMany: async (args: any) => hostelRoomsForDeletion.filter((room) =>
      !args.where?.blockId || room.blockId === args.where.blockId
    ),
    delete: async (args: any) => ({ id: args.where.id }),
  },
  auditLog: { create: async () => ({}) },
};

let isAdminPageAuthorized: any;
let serviceMod: any;
let bedsRoute: any;
let leaveRequestsRoute: any;
let maintenanceRoute: any;
let hostelBlocksRoute: any;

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
  hostelBlocksRoute = await import("../app/api/admin/hostel/blocks/[id]/route");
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

test("hostel block Warden assignments are limited to active Warden accounts in the same institution", async () => {
  schemaProfile = "camel";
  serviceMod.resetHostelSchemaCapabilitiesForTests();
  wardenEligible = true;
  const created = await serviceMod.createHostelBlock(INST_ALPHA, {
    name: "North Wing",
    type: "BOYS",
    wardenUserId: "warden-1",
    actorUserId: "admin-1",
  });
  assert.equal(created.wardenUserId, "warden-1");
  assert.deepEqual(wardenLookupArgs.where, {
    id: "warden-1",
    institutionId: INST_ALPHA,
    role: "HOSTEL_WARDEN",
    status: "ACTIVE",
    isActive: true,
  });

  wardenEligible = false;
  await assert.rejects(
    () => serviceMod.createHostelBlock(INST_ALPHA, {
      name: "South Wing",
      type: "GIRLS",
      wardenUserId: "other-institution-user",
    }),
    /active HOSTEL_WARDEN staff in this institution/
  );
  wardenEligible = true;
});

test("hostel block partial updates preserve omitted fields and allow explicit clears", async () => {
  schemaProfile = "camel";
  serviceMod.resetHostelSchemaCapabilitiesForTests();
  authState.permissions = [PERMISSIONS.HOSTEL_READ, PERMISSIONS.HOSTEL_WRITE];
  hostelBlockState = {
    id: "block-1", institutionId: INST_ALPHA, name: "North Wing", type: "BOYS",
    address: "12 Campus Road", phone: "555-0100", wardenUserId: null,
  };

  await serviceMod.updateHostelBlock(INST_ALPHA, "block-1", { name: "Renamed Wing" });
  assert.equal(hostelBlockState.name, "Renamed Wing");
  assert.equal(hostelBlockState.address, "12 Campus Road");
  assert.equal(hostelBlockState.phone, "555-0100");

  await serviceMod.updateHostelBlock(INST_ALPHA, "block-1", { type: "GIRLS" });
  assert.equal(hostelBlockState.type, "GIRLS");
  assert.equal(hostelBlockState.address, "12 Campus Road");
  assert.equal(hostelBlockState.phone, "555-0100");

  await serviceMod.updateHostelBlock(INST_ALPHA, "block-1", { wardenUserId: "warden-2" });
  assert.equal(hostelBlockState.wardenUserId, "warden-2");
  assert.equal(hostelBlockState.address, "12 Campus Road");
  assert.equal(hostelBlockState.phone, "555-0100");

  const put = async (body: unknown) => hostelBlocksRoute.PUT(
    new NextRequest("http://localhost/api/admin/hostel/blocks/block-1", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: "block-1" }) },
  );

  const addressResponse = await put({ address: "New Campus Road" });
  assert.equal(addressResponse.status, 200);
  assert.equal(hostelBlockState.address, "New Campus Road");
  assert.equal(hostelBlockState.phone, "555-0100");

  const phoneResponse = await put({ phone: "555-0199" });
  assert.equal(phoneResponse.status, 200);
  assert.equal(hostelBlockState.phone, "555-0199");
  assert.equal(hostelBlockState.address, "New Campus Road");

  await put({ address: "" });
  assert.equal(hostelBlockState.address, null, "explicit empty address retains clear-to-null behavior");
  await put({ phone: null });
  assert.equal(hostelBlockState.phone, null, "explicit null phone retains clear-to-null behavior");

  const invalidResponse = await put({ address: 42 });
  assert.equal(invalidResponse.status, 400);

  authState.permissions = [PERMISSIONS.HOSTEL_READ];
  const unauthorizedResponse = await put({ name: "Unauthorized update" });
  assert.equal(unauthorizedResponse.status, 403);
  authState.permissions = [PERMISSIONS.HOSTEL_READ, PERMISSIONS.HOSTEL_WRITE];
});

test("hostel block deletion protects every non-vacant or allocated room state and allows unused deletion", async () => {
  schemaProfile = "camel";
  serviceMod.resetHostelSchemaCapabilitiesForTests();
  hostelBlockState = {
    id: "block-1", institutionId: INST_ALPHA, name: "North Wing", type: "BOYS",
    address: null, phone: null, wardenUserId: null,
  };
  hostelRoomsForDeletion = [{ id: "room-1", blockId: "block-1", roomNumber: "101" }];
  hostelBedsForDeletion = [{ id: "bed-1", roomId: "room-1", bedNumber: "Bed 1", status: "OCCUPIED" }];
  hostelAllocationsForDeletion = [];
  maintenanceTicketsForDeletion = [];
  deletedHostelBlockIds = [];

  await assert.rejects(
    () => serviceMod.deleteHostelBlock(INST_ALPHA, "block-1"),
    /bed Bed 1 is OCCUPIED/
  );
  hostelBedsForDeletion[0].status = "RESERVED";
  await assert.rejects(
    () => serviceMod.deleteHostelBlock(INST_ALPHA, "block-1"),
    /bed Bed 1 is RESERVED/
  );
  hostelBedsForDeletion[0].status = "MAINTENANCE";
  await assert.rejects(
    () => serviceMod.deleteHostelBlock(INST_ALPHA, "block-1"),
    /bed Bed 1 is MAINTENANCE/
  );

  // Protect active allocation state even when the bed flag is inconsistent.
  hostelBedsForDeletion[0].status = "VACANT";
  hostelAllocationsForDeletion = [{ id: "allocation-1", status: "ACTIVE", roomId: "room-1", bedId: "bed-1" }];
  await assert.rejects(
    () => serviceMod.deleteHostelBlock(INST_ALPHA, "block-1"),
    /allocation records are linked/
  );

  // Historical rows are also retained because schema cascade rules may remove them.
  hostelAllocationsForDeletion = [{ id: "allocation-2", status: "VACATED", roomId: "room-1", bedId: "bed-1" }];
  await assert.rejects(
    () => serviceMod.deleteHostelBlock(INST_ALPHA, "block-1"),
    /allocation records are linked/
  );
  hostelAllocationsForDeletion = [];
  maintenanceTicketsForDeletion = [{ id: "ticket-1", status: "OPEN" }];
  await assert.rejects(
    () => serviceMod.deleteHostelBlock(INST_ALPHA, "block-1"),
    /open maintenance tickets/
  );
  maintenanceTicketsForDeletion = [];

  // The authenticated tenant cannot delete a block owned by another institution.
  hostelBlockState.institutionId = "22222222-2222-4222-8222-222222222222";
  await assert.rejects(
    () => serviceMod.deleteHostelBlock(INST_ALPHA, "block-1"),
    /not found or access denied/
  );
  assert.deepEqual(deletedHostelBlockIds, []);

  hostelBlockState.institutionId = INST_ALPHA;
  hostelRoomsForDeletion = [];
  hostelBedsForDeletion = [];
  const deleted = await serviceMod.deleteHostelBlock(INST_ALPHA, "block-1");
  assert.equal(deleted.success, true);
  assert.deepEqual(deletedHostelBlockIds, ["block-1"]);
  hostelBedsForDeletion = null;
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
