import "server-only";
import type { PoolDiagnostics } from "./pool-diagnostics";

export type DashboardPerformanceSource = "institution_admin" | "super_admin";
export type DashboardOperationKind = "database_client_call" | "dashboard_task";
export type DashboardPoolStats = () => PoolDiagnostics | null;

export type DashboardRequestTimer = {
  startedAt: number;
  poolBefore: PoolDiagnostics | null;
};

type DashboardOperationOptions = {
  enabled: boolean;
  source: DashboardPerformanceSource;
  correlationId: string;
  operation: string;
  kind: DashboardOperationKind;
  getPoolStats: DashboardPoolStats;
};

export function startDashboardRequestTimer(
  enabled: boolean,
  getPoolStats: DashboardPoolStats,
): DashboardRequestTimer | null {
  if (!enabled) return null;
  return { startedAt: performance.now(), poolBefore: getPoolStats() };
}

export function finishDashboardRequestTimer(
  source: DashboardPerformanceSource,
  correlationId: string,
  route: string,
  responseStatus: number,
  timer: DashboardRequestTimer | null,
  getPoolStats: DashboardPoolStats,
): void {
  if (!timer) return;

  console.info(`[${source === "super_admin" ? "SuperAdmin" : "InstitutionAdmin"}Perf]`, JSON.stringify({
    correlationId,
    operation: "dashboard.request",
    route,
    durationKind: "route_handler_elapsed",
    requestElapsedMs: Math.round((performance.now() - timer.startedAt) * 100) / 100,
    responseStatus,
    poolBefore: timer.poolBefore,
    poolAfter: getPoolStats(),
  }));
}

export function measureDashboardOperation<T>(
  options: DashboardOperationOptions,
  run: () => Promise<T>,
): Promise<T> {
  if (!options.enabled) return run();

  const startedAt = performance.now();
  const poolBefore = options.getPoolStats();
  let fulfilled = false;
  const writeTiming = () => {
    const durationField = options.kind === "database_client_call" ? "clientElapsedMs" : "taskElapsedMs";
    const durationKind = options.kind === "database_client_call"
      ? "client_call_includes_pool_acquisition_network_and_database"
      : "service_task_elapsed_includes_nested_work";

    console.info(`[${options.source === "super_admin" ? "SuperAdmin" : "InstitutionAdmin"}Perf]`, JSON.stringify({
      correlationId: options.correlationId,
      operation: options.operation,
      durationKind,
      [durationField]: Math.round((performance.now() - startedAt) * 100) / 100,
      outcome: fulfilled ? "fulfilled" : "rejected",
      poolBefore,
      poolAfter: options.getPoolStats(),
    }));
  };

  let operation: Promise<T>;
  try {
    operation = run();
  } catch (error) {
    writeTiming();
    return Promise.reject(error);
  }

  return operation.then((result) => {
    fulfilled = true;
    return result;
  }).finally(writeTiming);
}
