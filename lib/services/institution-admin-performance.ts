import "server-only";
import { getRootDbPoolStats } from "@/lib/db";
import {
  finishDashboardRequestTimer,
  measureDashboardOperation,
  startDashboardRequestTimer,
  type DashboardRequestTimer,
} from "@/lib/db/dashboard-performance";

const TIMING_ENABLED = process.env.INSTITUTION_ADMIN_PERF_TIMING === "1";

export function startInstitutionAdminDashboardTimer(): DashboardRequestTimer | null {
  return startDashboardRequestTimer(TIMING_ENABLED, getRootDbPoolStats);
}

export function finishInstitutionAdminDashboardTimer(
  correlationId: string,
  timer: DashboardRequestTimer | null,
  responseStatus: number,
): void {
  finishDashboardRequestTimer(
    "institution_admin",
    correlationId,
    "api.admin.dashboard",
    responseStatus,
    timer,
    getRootDbPoolStats,
  );
}

export function measureInstitutionAdminDashboardOperation<T>(
  correlationId: string,
  operation: string,
  kind: "database_client_call" | "dashboard_task",
  run: () => Promise<T>,
): Promise<T> {
  return measureDashboardOperation({
    enabled: TIMING_ENABLED,
    source: "institution_admin",
    correlationId,
    operation,
    kind,
    getPoolStats: getRootDbPoolStats,
  }, run);
}
