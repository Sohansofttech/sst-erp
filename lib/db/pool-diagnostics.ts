import type { Pool } from "pg";

export type PoolDiagnostics = {
  total: number;
  active: number;
  idle: number;
  waiting: number;
};

type PoolStatsSource = Pick<Pool, "totalCount" | "idleCount" | "waitingCount">;

export function getPoolDiagnostics(pool: PoolStatsSource | null | undefined): PoolDiagnostics | null {
  if (!pool) return null;

  return {
    total: pool.totalCount,
    active: pool.totalCount - pool.idleCount,
    idle: pool.idleCount,
    waiting: pool.waitingCount,
  };
}
