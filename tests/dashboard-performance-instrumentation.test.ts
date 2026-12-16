import assert from "node:assert/strict";
import { test } from "node:test";
import {
  finishDashboardRequestTimer,
  measureDashboardOperation,
  startDashboardRequestTimer,
} from "../lib/db/dashboard-performance";
import { getPoolDiagnostics } from "../lib/db/pool-diagnostics";

test("pool diagnostics report active, idle, waiting and total clients", () => {
  assert.deepEqual(
    getPoolDiagnostics({ totalCount: 6, idleCount: 2, waitingCount: 3 }),
    { total: 6, active: 4, idle: 2, waiting: 3 },
  );
  assert.equal(getPoolDiagnostics(null), null);
});

test("dashboard operation timing is opt-in and does not log operation results", async () => {
  const originalInfo = console.info;
  const logs: string[] = [];
  let poolReads = 0;
  console.info = (_prefix?: unknown, json?: unknown) => {
    logs.push(String(json));
  };
  const poolStats = () => {
    poolReads += 1;
    return { total: 4, active: 2, idle: 2, waiting: 1 };
  };

  try {
    const disabledResult = await measureDashboardOperation({
      enabled: false,
      source: "institution_admin",
      correlationId: "test-request",
      operation: "dashboard.metrics.students",
      kind: "database_client_call",
      getPoolStats: poolStats,
    }, async () => "sensitive-result");
    assert.equal(disabledResult, "sensitive-result");
    assert.equal(poolReads, 0);
    assert.equal(logs.length, 0);

    const result = await measureDashboardOperation({
      enabled: true,
      source: "institution_admin",
      correlationId: "test-request",
      operation: "dashboard.metrics.students",
      kind: "database_client_call",
      getPoolStats: poolStats,
    }, async () => "sensitive-result");
    assert.equal(result, "sensitive-result");
    assert.equal(logs.length, 1);
    const entry = JSON.parse(logs[0]);
    assert.equal(entry.durationKind, "client_call_includes_pool_acquisition_network_and_database");
    assert.equal(typeof entry.clientElapsedMs, "number");
    assert.deepEqual(entry.poolBefore, { total: 4, active: 2, idle: 2, waiting: 1 });
    assert.deepEqual(entry.poolAfter, { total: 4, active: 2, idle: 2, waiting: 1 });
    assert.equal(JSON.stringify(entry).includes("sensitive-result"), false);
  } finally {
    console.info = originalInfo;
  }
});

test("dashboard request timing records handler duration and response status", () => {
  const originalInfo = console.info;
  const logs: string[] = [];
  console.info = (_prefix?: unknown, json?: unknown) => {
    logs.push(String(json));
  };

  try {
    const timer = startDashboardRequestTimer(true, () => ({
      total: 3,
      active: 1,
      idle: 2,
      waiting: 0,
    }));
    finishDashboardRequestTimer(
      "super_admin",
      "test-request",
      "api.super-admin.dashboard",
      200,
      timer,
      () => ({ total: 3, active: 2, idle: 1, waiting: 0 }),
    );

    assert.equal(logs.length, 1);
    const entry = JSON.parse(logs[0]);
    assert.equal(entry.durationKind, "route_handler_elapsed");
    assert.equal(typeof entry.requestElapsedMs, "number");
    assert.equal(entry.responseStatus, 200);
    assert.deepEqual(entry.poolBefore, { total: 3, active: 1, idle: 2, waiting: 0 });
    assert.deepEqual(entry.poolAfter, { total: 3, active: 2, idle: 1, waiting: 0 });
  } finally {
    console.info = originalInfo;
  }
});

test("Super Admin Prisma wrapper records client-call timing without query arguments", async () => {
  const previousFlag = process.env.SUPER_ADMIN_PERF_TIMING;
  const originalInfo = console.info;
  const logs: string[] = [];
  process.env.SUPER_ADMIN_PERF_TIMING = "1";
  console.info = (_prefix?: unknown, json?: unknown) => {
    logs.push(String(json));
  };

  try {
    const { withSuperAdminDbOperationTimings } = await import("../lib/super-admin/performance");
    const client = {
      student: {
        count: async (args: unknown) => {
          assert.deepEqual(args, { where: { status: "ACTIVE" } });
          return 7;
        },
      },
    };
    const measured = withSuperAdminDbOperationTimings(client, "test-request", "dashboard");

    assert.equal(await measured.student.count({ where: { status: "ACTIVE" } }), 7);
    assert.equal(logs.length, 1);
    const entry = JSON.parse(logs[0]);
    assert.equal(entry.operation, "dashboard.student.count");
    assert.equal(entry.durationKind, "client_call_includes_pool_acquisition_network_and_database");
    assert.equal(JSON.stringify(entry).includes("ACTIVE"), false);
  } finally {
    console.info = originalInfo;
    if (previousFlag === undefined) delete process.env.SUPER_ADMIN_PERF_TIMING;
    else process.env.SUPER_ADMIN_PERF_TIMING = previousFlag;
  }
});
