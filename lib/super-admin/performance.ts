import "server-only";
import { after } from "next/server";
import { getRolePoolStats } from "@/lib/db/role-pools";
import {
  finishDashboardRequestTimer,
  measureDashboardOperation,
  startDashboardRequestTimer,
  type DashboardRequestTimer,
} from "@/lib/db/dashboard-performance";

const TIMING_ENABLED = process.env.SUPER_ADMIN_PERF_TIMING === "1";

export function startSuperAdminTimer(): number {
  return TIMING_ENABLED ? performance.now() : 0;
}

export function startSuperAdminRequestTimer(): DashboardRequestTimer | null {
  return startDashboardRequestTimer(TIMING_ENABLED, () => getRolePoolStats("SUPER_ADMIN"));
}

export function finishSuperAdminRequestTimer(
  correlationId: string,
  timer: DashboardRequestTimer | null,
  responseStatus: number,
): void {
  finishDashboardRequestTimer(
    "super_admin",
    correlationId,
    "api.super-admin.dashboard",
    responseStatus,
    timer,
    () => getRolePoolStats("SUPER_ADMIN"),
  );
}

export function scheduleSuperAdminPageTiming(
  correlationId: string,
  route: string,
  startedAt: number,
): void {
  if (!TIMING_ENABLED) return;
  const poolBefore = getRolePoolStats("SUPER_ADMIN");
  after(() => {
    console.info("[SuperAdminPerf]", JSON.stringify({
      correlationId,
      operation: "page.render",
      route,
      durationKind: "server_component_render_elapsed",
      elapsedMs: Math.round((performance.now() - startedAt) * 100) / 100,
      poolBefore,
      poolAfter: getRolePoolStats("SUPER_ADMIN"),
    }));
  });
}

/**
 * Opt-in client-call timing includes pool checkout, network round trip, and
 * database execution; it does not isolate PostgreSQL execution time.
 */
export async function measureSuperAdminDb<T>(
  correlationId: string,
  operation: string,
  run: () => Promise<T>,
): Promise<T> {
  return measureDashboardOperation({
    enabled: TIMING_ENABLED,
    source: "super_admin",
    correlationId,
    operation,
    kind: "database_client_call",
    getPoolStats: () => getRolePoolStats("SUPER_ADMIN"),
  }, run);
}

export async function measureSuperAdminTask<T>(
  correlationId: string,
  operation: string,
  run: () => Promise<T>,
): Promise<T> {
  return measureDashboardOperation({
    enabled: TIMING_ENABLED,
    source: "super_admin",
    correlationId,
    operation,
    kind: "dashboard_task",
    getPoolStats: () => getRolePoolStats("SUPER_ADMIN"),
  }, run);
}

export function withSuperAdminDbOperationTimings<T extends object>(
  client: T,
  correlationId: string,
  prefix: string,
): T {
  if (!TIMING_ENABLED) return client;

  const measuredOperations = new Set(["count", "findMany", "findFirst", "findUnique", "groupBy", "aggregate"]);
  return new Proxy(client, {
    get(target, property, receiver) {
      const delegate = Reflect.get(target, property, receiver);
      if (typeof property !== "string" || property.startsWith("$") || !delegate || typeof delegate !== "object") {
        return delegate;
      }

      return new Proxy(delegate, {
        get(model, operation, modelReceiver) {
          const method = Reflect.get(model, operation, modelReceiver);
          if (typeof operation !== "string" || !measuredOperations.has(operation) || typeof method !== "function") {
            return method;
          }
          return (...args: unknown[]) => measureSuperAdminDb(
            correlationId,
            `${prefix}.${property}.${operation}`,
            () => Reflect.apply(method, model, args),
          );
        },
      });
    },
  });
}
