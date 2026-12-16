import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import Module from "node:module";
import { NextRequest } from "next/server";
import { PERMISSIONS } from "../lib/security/rbac";

const INST_ALPHA = "11111111-1111-4111-8111-111111111111";
const INST_BETA = "22222222-2222-4222-8222-222222222222";

function mockModules(mocks: Record<string, unknown>) {
  const originalLoad = Reflect.get(Module, "_load");
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (Object.prototype.hasOwnProperty.call(mocks, request)) {
      return mocks[request];
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });
  return () => Reflect.set(Module, "_load", originalLoad);
}

test("Gate Management moved to People & Workload in AdminSidebar with no duplicate under Campus Services", () => {
  const sidebarPath = path.join(process.cwd(), "components/layout/AdminSidebar.tsx");
  const sidebarSrc = fs.readFileSync(sidebarPath, "utf8");

  const campusIdx = sidebarSrc.indexOf("const campusServiceLinks");
  const peopleIdx = sidebarSrc.indexOf("People & Workload");
  const academicOpsIdx = sidebarSrc.indexOf("Academic Operations");

  assert.ok(campusIdx !== -1 && peopleIdx !== -1 && academicOpsIdx !== -1);
  const campusBlock = sidebarSrc.slice(campusIdx, sidebarSrc.indexOf("];", campusIdx));
  const peopleBlock = sidebarSrc.slice(peopleIdx, academicOpsIdx);

  assert.equal(campusBlock.includes("/admin/gate-management"), false);
  assert.match(peopleBlock, /href="\/admin\/gate-management"/);
  assert.match(peopleBlock, /<span>Gate Management<\/span>/);

  const occurrences = sidebarSrc.match(/href="\/admin\/gate-management"|href:\s*"\/admin\/gate-management"/g) || [];
  assert.equal(occurrences.length, 1);
});

test("Gate Management RBAC allows Institution Admin and permitted roles while denying unauthorized roles", async () => {
  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: {}, db: {} },
    "@/lib/super-admin/prisma": { __esModule: true, prisma: {} },
    "@/lib/services/institution-branding.service": { resolveInstitutionBranding: async () => null },
    "@/lib/services/credential-management.service": {},
  });
  try {
    const { isAdminPageAuthorized } = await import("../lib/security/admin-page-guard");
    assert.equal(isAdminPageAuthorized("/admin/gate-management", "INSTITUTION_ADMIN", []), true);
    assert.equal(
      isAdminPageAuthorized("/admin/gate-management", "HOSTEL_WARDEN", [PERMISSIONS.HOSTEL_READ]),
      false,
    );
    assert.equal(
      isAdminPageAuthorized("/admin/gate-management", "ACCOUNTANT", [PERMISSIONS.FEES_READ]),
      false,
    );
    assert.equal(
      isAdminPageAuthorized("/admin/gate-management", "ADMISSIONS_OFFICER", [PERMISSIONS.SECURITY_GATE_READ]),
      true,
    );
    assert.equal(
      isAdminPageAuthorized("/admin/transport", "TRANSPORT_OFFICER", [PERMISSIONS.TRANSPORT_READ]),
      true,
    );
    assert.equal(
      isAdminPageAuthorized("/admin/transport", "ACCOUNTANT", [PERMISSIONS.FEES_READ]),
      false,
    );
  } finally {
    restore();
  }
});

test("Gate Management Overview removes View All buttons while keeping all 5 cards IST-accurate", () => {
  const pageSrc = fs.readFileSync(path.join(process.cwd(), "app/admin/gate-management/page.tsx"), "utf8");
  const overviewStart = pageSrc.indexOf("{/* TAB 1: Overview */}");
  const overviewEnd = pageSrc.indexOf("{/* TAB 2: Visitor Passes & Badges */}");
  assert.ok(overviewStart !== -1 && overviewEnd !== -1 && overviewEnd > overviewStart);

  const overviewSlice = pageSrc.slice(overviewStart, overviewEnd);
  assert.equal(overviewSlice.includes("View All"), false, "Overview must not contain View All buttons");
  assert.ok(overviewSlice.includes("Today&apos;s Visitor Activity"));
  assert.ok(overviewSlice.includes("Recent Student Transit Movements"));
  assert.ok(overviewSlice.includes("items-stretch") && overviewSlice.includes("flex flex-col h-full"));

  assert.match(pageSrc, /setReportMovementFilter\(togglingOff \? "ALL" : "CHECKINS"\)/);
  assert.match(pageSrc, /setReportMovementFilter\(togglingOff \? "ALL" : "CHECKOUTS"\)/);
  assert.match(pageSrc, /visitorDateScope/);
  assert.match(pageSrc, /toIstDateKey/);
});

test("Gate Management dashboard reuses existing UI components, IST metrics, 6 tabs, and 5 clickable cards", () => {
  const pageSrc = fs.readFileSync(path.join(process.cwd(), "app/admin/gate-management/page.tsx"), "utf8");
  assert.match(pageSrc, /InteractiveSummaryCard/);
  assert.match(pageSrc, /label="Currently on Campus"/);
  assert.match(pageSrc, /label="Total Check-ins Today"/);
  assert.match(pageSrc, /label="Total Check-outs Today"/);
  assert.match(pageSrc, /label="Gate Checkpoints"/);
  assert.match(pageSrc, /label="Security Personnel"/);

  for (const label of [
    "Overview",
    "Visitor Passes & Badges",
    "Student In / Out Transit Logs",
    "Security Staff",
    "Gate Checkpoints",
    "Reports & Activity Logs",
  ]) {
    assert.ok(pageSrc.includes(label), `Missing tab label: ${label}`);
  }
  assert.match(pageSrc, /type:\s*"SECURITY_STAFF_UPDATE_ROLE"/);
  assert.equal(pageSrc.includes("4 Active"), false);
});

test("Gate Management IST date boundaries, checkpoints, and overview are institution-scoped", async () => {
  const seenWhereInstitutions: string[] = [];
  const settingStore = new Map<string, any>();

  const restore = mockModules({
    "@/lib/db": {
      __esModule: true,
      default: {
        visitorPass: {
          count: async (args: any) => {
            seenWhereInstitutions.push(args?.where?.institutionId);
            return args?.where?.status === "CHECKED_IN" ? 2 : 1;
          },
          findMany: async (args: any) => {
            seenWhereInstitutions.push(args?.where?.institutionId);
            return [];
          },
        },
        campusInOutLog: {
          count: async (args: any) => {
            seenWhereInstitutions.push(args?.where?.institutionId);
            return args?.where?.logType === "ENTRY" ? 4 : 3;
          },
          findMany: async (args: any) => {
            seenWhereInstitutions.push(args?.where?.institutionId);
            return [];
          },
        },
        platformSetting: {
          findUnique: async (args: any) => settingStore.get(args?.where?.key) || null,
          upsert: async (args: any) => {
            const val = { key: args.where.key, value: args.create.value };
            settingStore.set(args.where.key, val);
            return val;
          },
        },
      },
    },
    "@/lib/services/institution-admin.service": {
      getCampusInOutLogs: async (instId: string) => {
        seenWhereInstitutions.push(instId);
        return [];
      },
      getVisitorPasses: async (instId: string) => {
        seenWhereInstitutions.push(instId);
        return [];
      },
      getSecurityStaff: async (instId: string) => {
        seenWhereInstitutions.push(instId);
        return [
          { id: "s1", role: "SECURITY_SUPERVISOR", isActive: true, status: "ACTIVE" },
          { id: "s2", role: "SECURITY_GUARD", isActive: true, status: "ACTIVE" },
        ];
      },
      recordAuditLog: async () => ({}),
    },
  });

  try {
    const svc = await import(`../lib/services/gate-management.service?t=${Date.now()}`);
    const bounds = svc.getIstDayBoundsUtc("2026-12-15");
    assert.equal(bounds.start.toISOString(), "2026-12-14T18:30:00.000Z");
    assert.equal(bounds.end.toISOString(), "2026-12-15T18:30:00.000Z");

    assert.throws(() => svc.getIstDayBoundsUtc("15-12-2026"), /Invalid date format/);
    assert.throws(
      () => svc.getIstRangeBoundsUtc("2026-12-20", "2026-12-15"),
      /Start date cannot be later than end date/,
    );

    await svc.saveGateCheckpoint(INST_ALPHA, {
      name: "North Gate",
      location: "North Wing",
      gateType: "MAIN",
      status: "ACTIVE",
      actorUserId: "admin-1",
    });

    const alphaCheckpoints = await svc.getGateCheckpoints(INST_ALPHA);
    const betaCheckpoints = await svc.getGateCheckpoints(INST_BETA);
    assert.equal(alphaCheckpoints.length, 1);
    assert.equal(betaCheckpoints.length, 0);

    // Cross-institution delete must fail cleanly without touching INST_ALPHA's checkpoint
    await assert.rejects(
      () => svc.deleteGateCheckpoint(INST_BETA, alphaCheckpoints[0].id, "admin-beta"),
      /Gate checkpoint not found for this institution/,
    );
    assert.equal((await svc.getGateCheckpoints(INST_ALPHA)).length, 1);

    // Duplicate checkpoint name in same institution rejected
    await assert.rejects(
      () => svc.saveGateCheckpoint(INST_ALPHA, { name: "north gate", gateType: "MAIN", status: "ACTIVE" }),
      /already exists/,
    );

    const overview = await svc.getGateManagementOverview(INST_ALPHA, "2026-12-15");
    assert.equal(overview.summary.currentlyOnCampus, 2);
    assert.equal(overview.summary.totalCheckInsToday, 5);
    assert.equal(overview.summary.totalCheckOutsToday, 4);
    assert.equal(overview.summary.activeCheckpoints, 1);
    assert.equal(overview.summary.supervisors, 1);
    assert.equal(overview.summary.guards, 1);
    assert.ok(seenWhereInstitutions.every((id) => id === INST_ALPHA));
  } finally {
    restore();
  }
});

test("Gate Management Overview removes View All buttons while keeping all 5 cards IST-accurate", () => {
  const pageSrc = fs.readFileSync(path.join(process.cwd(), "app/admin/gate-management/page.tsx"), "utf8");
  const overviewStart = pageSrc.indexOf("{/* TAB 1: Overview */}");
  const overviewEnd = pageSrc.indexOf("{/* TAB 2: Visitor Passes & Badges */}");
  assert.ok(overviewStart !== -1 && overviewEnd !== -1 && overviewEnd > overviewStart);

  const overviewSlice = pageSrc.slice(overviewStart, overviewEnd);
  assert.equal(overviewSlice.includes("View All"), false, "Overview must not contain View All buttons");
  assert.ok(overviewSlice.includes("Today&apos;s Visitor Activity"));
  assert.ok(overviewSlice.includes("Recent Student Transit Movements"));
  assert.ok(overviewSlice.includes("items-stretch") && overviewSlice.includes("flex flex-col h-full"));

  assert.match(pageSrc, /setReportMovementFilter\(togglingOff \? "ALL" : "CHECKINS"\)/);
  assert.match(pageSrc, /setReportMovementFilter\(togglingOff \? "ALL" : "CHECKOUTS"\)/);
  assert.match(pageSrc, /visitorDateScope/);
  assert.match(pageSrc, /toIstDateKey/);
});

test("Gate Management API route separates student transit from visitors and isolates institutions", async () => {
  const visitorCalls: any[] = [];
  const checkoutCalls: any[] = [];
  const studentCalls: any[] = [];
  let roleCtx = { institutionId: INST_ALPHA, userId: "admin-1", actorDisplayName: "Admin User", userRole: "INSTITUTION_ADMIN" };
  let denyRole = false;

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: {} },
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => {
        if (denyRole) {
          const err: any = new Error("Forbidden");
          err.statusCode = 403;
          throw err;
        }
        return roleCtx;
      },
      handleAdminApiError: (e: any) =>
        new Response(JSON.stringify({ success: false, error: e.message }), { status: e.statusCode || 500 }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/security/rbac": { PERMISSIONS: { SECURITY_GATE_READ: "security:gate:read" } },
    "@/lib/services/institution-admin.service": {
      getCampusInOutLogs: async () => [],
      getCampusInOutLogsCount: async () => 0,
      createCampusInOutLog: async (instId: string, payload: any) => {
        studentCalls.push({ instId, payload });
        return { id: "log-1", ...payload };
      },
      getVisitorPasses: async () => [],
      getVisitorPassesCount: async () => 0,
      createVisitorPass: async (instId: string, payload: any) => {
        visitorCalls.push({ instId, payload });
        return { id: "vp-1", passNumber: "VP-2026-0001", ...payload };
      },
      checkoutVisitorPass: async (instId: string, passId: string, actorId: string) => {
        checkoutCalls.push({ instId, passId, actorId });
        return { id: passId, status: "CHECKED_OUT" };
      },
      createSecurityStaff: async () => ({}),
      getSecurityStaff: async () => [],
      updateSecurityStaffRole: async () => ({}),
      revokeSecurityStaff: async () => ({ message: "ok" }),
    },
    "@/lib/services/gate-management.service": {
      GateValidationError: class extends Error {},
      getGateCheckpoints: async () => [],
      saveGateCheckpoint: async () => ({}),
      deleteGateCheckpoint: async () => ({ checkpoint: { name: "G" } }),
      getGateManagementOverview: async () => ({ summary: {} }),
      getGateReportsAndActivity: async () => ({ visitors: [], studentLogs: [], auditLogs: [], gateBreakdown: [] }),
    },
  });

  try {
    const route = await import(`../app/api/admin/gate-management/route?t=${Date.now()}`);

    const visitorRes = await route.POST(
      new NextRequest("http://localhost/api/admin/gate-management", {
        method: "POST",
        body: JSON.stringify({
          visitorName: "Parent Guest",
          phoneNumber: "9876543210",
          purpose: "Admission inquiry",
          hostName: "Admissions Office",
        }),
      }),
    );
    assert.equal(visitorRes.status, 200);
    assert.equal(visitorCalls.length, 1);
    assert.equal(studentCalls.length, 0);
    assert.equal(visitorCalls[0].instId, INST_ALPHA);

    const checkoutRes = await route.PUT(
      new NextRequest("http://localhost/api/admin/gate-management", {
        method: "PUT",
        body: JSON.stringify({ passId: "vp-1" }),
      }),
    );
    assert.equal(checkoutRes.status, 200);
    assert.deepEqual(checkoutCalls[0], { instId: INST_ALPHA, passId: "vp-1", actorId: "admin-1" });

    const studentRes = await route.POST(
      new NextRequest("http://localhost/api/admin/gate-management", {
        method: "POST",
        body: JSON.stringify({
          type: "CAMPUS_STUDENT_LOG",
          studentId: "stu-1",
          logType: "ENTRY",
          gateName: "Main Gate",
        }),
      }),
    );
    assert.equal(studentRes.status, 200);
    assert.equal(studentCalls.length, 1);
    assert.equal(visitorCalls.length, 1);
    assert.equal(studentCalls[0].payload.verifiedBy, "Admin User");

    denyRole = true;
    const deniedRes = await route.GET(new NextRequest("http://localhost/api/admin/gate-management?tab=overview"));
    assert.equal(deniedRes.status, 403);
  } finally {
    restore();
  }
});

test("Gate Management Overview removes View All buttons while keeping all 5 cards IST-accurate", () => {
  const pageSrc = fs.readFileSync(path.join(process.cwd(), "app/admin/gate-management/page.tsx"), "utf8");
  const overviewStart = pageSrc.indexOf("{/* TAB 1: Overview */}");
  const overviewEnd = pageSrc.indexOf("{/* TAB 2: Visitor Passes & Badges */}");
  assert.ok(overviewStart !== -1 && overviewEnd !== -1 && overviewEnd > overviewStart);

  const overviewSlice = pageSrc.slice(overviewStart, overviewEnd);
  assert.equal(overviewSlice.includes("View All"), false, "Overview must not contain View All buttons");
  assert.ok(overviewSlice.includes("Today&apos;s Visitor Activity"));
  assert.ok(overviewSlice.includes("Recent Student Transit Movements"));
  assert.ok(overviewSlice.includes("items-stretch") && overviewSlice.includes("flex flex-col h-full"));

  assert.match(pageSrc, /setReportMovementFilter\(togglingOff \? "ALL" : "CHECKINS"\)/);
  assert.match(pageSrc, /setReportMovementFilter\(togglingOff \? "ALL" : "CHECKOUTS"\)/);
  assert.match(pageSrc, /visitorDateScope/);
  assert.match(pageSrc, /toIstDateKey/);
});

test("Gate API forwards server actorUserId on SECURITY_STAFF_UPDATE_ROLE/REVOKE and SAVE/DELETE checkpoint", async () => {
  const roleUpdates: any[] = [];
  const revocations: any[] = [];
  const checkpointSaves: any[] = [];
  const checkpointDeletes: any[] = [];

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: {} },
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => ({
        institutionId: INST_ALPHA,
        userId: "admin-actor-99",
        actorDisplayName: "Principal Rao",
        userRole: "INSTITUTION_ADMIN",
      }),
      handleAdminApiError: (e: any) =>
        new Response(JSON.stringify({ success: false, error: e.message }), { status: e.statusCode || 500 }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/security/rbac": { PERMISSIONS: { SECURITY_GATE_READ: "security:gate:read" } },
    "@/lib/services/institution-admin.service": {
      getCampusInOutLogs: async () => [],
      getCampusInOutLogsCount: async () => 0,
      createCampusInOutLog: async () => ({}),
      getVisitorPasses: async () => [],
      getVisitorPassesCount: async () => 0,
      createVisitorPass: async () => ({}),
      checkoutVisitorPass: async () => ({}),
      createSecurityStaff: async () => ({}),
      getSecurityStaff: async () => [],
      updateSecurityStaffRole: async (instId: string, data: any) => {
        roleUpdates.push({ instId, data });
        return { id: data.userId, role: data.newRole };
      },
      revokeSecurityStaff: async (instId: string, data: any) => {
        revocations.push({ instId, data });
        return { success: true, message: "Revoked" };
      },
    },
    "@/lib/services/gate-management.service": {
      GateValidationError: class extends Error {},
      getGateCheckpoints: async () => [],
      saveGateCheckpoint: async (instId: string, data: any) => {
        checkpointSaves.push({ instId, data });
        return { id: "cp-1", ...data };
      },
      deleteGateCheckpoint: async (instId: string, id: string, actorId: string) => {
        checkpointDeletes.push({ instId, id, actorId });
        return { removed: true, checkpoint: { name: "East Gate" } };
      },
      getGateManagementOverview: async () => ({ summary: {} }),
      getGateReportsAndActivity: async () => ({ visitors: [], studentLogs: [], auditLogs: [], gateBreakdown: [] }),
    },
  });

  try {
    const route = await import(`../app/api/admin/gate-management/route?t=${Date.now()}-actors`);

    const roleRes = await route.PUT(
      new NextRequest("http://localhost/api/admin/gate-management", {
        method: "PUT",
        body: JSON.stringify({ type: "SECURITY_STAFF_UPDATE_ROLE", userId: "guard-1", role: "SECURITY_SUPERVISOR" }),
      }),
    );
    assert.equal(roleRes.status, 200);
    assert.deepEqual(roleUpdates[0], {
      instId: INST_ALPHA,
      data: { userId: "guard-1", newRole: "SECURITY_SUPERVISOR", actorUserId: "admin-actor-99" },
    });

    const revokeRes = await route.PUT(
      new NextRequest("http://localhost/api/admin/gate-management", {
        method: "PUT",
        body: JSON.stringify({ type: "SECURITY_STAFF_REVOKE", userId: "guard-1" }),
      }),
    );
    assert.equal(revokeRes.status, 200);
    assert.deepEqual(revocations[0], {
      instId: INST_ALPHA,
      data: { userId: "guard-1", actorUserId: "admin-actor-99" },
    });

    const cpSaveRes = await route.POST(
      new NextRequest("http://localhost/api/admin/gate-management", {
        method: "POST",
        body: JSON.stringify({ type: "SAVE_CHECKPOINT", name: "East Gate", gateType: "PEDESTRIAN", status: "ACTIVE" }),
      }),
    );
    assert.equal(cpSaveRes.status, 200);
    assert.equal(checkpointSaves[0].instId, INST_ALPHA);
    assert.equal(checkpointSaves[0].data.actorUserId, "admin-actor-99");

    const cpDelRes = await route.DELETE(
      new NextRequest("http://localhost/api/admin/gate-management", {
        method: "DELETE",
        body: JSON.stringify({ type: "DELETE_CHECKPOINT", id: "cp-1" }),
      }),
    );
    assert.equal(cpDelRes.status, 200);
    assert.deepEqual(checkpointDeletes[0], { instId: INST_ALPHA, id: "cp-1", actorId: "admin-actor-99" });
  } finally {
    restore();
  }
});

test("Gate Management Overview removes View All buttons while keeping all 5 cards IST-accurate", () => {
  const pageSrc = fs.readFileSync(path.join(process.cwd(), "app/admin/gate-management/page.tsx"), "utf8");
  const overviewStart = pageSrc.indexOf("{/* TAB 1: Overview */}");
  const overviewEnd = pageSrc.indexOf("{/* TAB 2: Visitor Passes & Badges */}");
  assert.ok(overviewStart !== -1 && overviewEnd !== -1 && overviewEnd > overviewStart);

  const overviewSlice = pageSrc.slice(overviewStart, overviewEnd);
  assert.equal(overviewSlice.includes("View All"), false, "Overview must not contain View All buttons");
  assert.ok(overviewSlice.includes("Today&apos;s Visitor Activity"));
  assert.ok(overviewSlice.includes("Recent Student Transit Movements"));
  assert.ok(overviewSlice.includes("items-stretch") && overviewSlice.includes("flex flex-col h-full"));

  assert.match(pageSrc, /setReportMovementFilter\(togglingOff \? "ALL" : "CHECKINS"\)/);
  assert.match(pageSrc, /setReportMovementFilter\(togglingOff \? "ALL" : "CHECKOUTS"\)/);
  assert.match(pageSrc, /visitorDateScope/);
  assert.match(pageSrc, /toIstDateKey/);
});
