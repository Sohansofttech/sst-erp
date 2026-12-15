import "server-only";
import { getRolePoolStats } from "@/lib/db/role-pools";
import { getRootDbPoolStats } from "@/lib/db";

const TIMING_ENABLED = process.env.SECURITY_OVERVIEW_TIMING === "1";

export async function measureSecurityTiming<T>(
  operation: string,
  run: () => Promise<T>,
  pool: "SUPER_ADMIN" | "ROOT" = "SUPER_ADMIN"
): Promise<T> {
  if (!TIMING_ENABLED) return run();

  const startedAt = performance.now();
  const readPoolStats = pool === "ROOT" ? getRootDbPoolStats : () => getRolePoolStats("SUPER_ADMIN");
  const poolBefore = readPoolStats();
  try {
    return await run();
  } finally {
    const poolAfter = readPoolStats();
    console.info("[SecurityOverviewPerf]", JSON.stringify({
      operation,
      elapsedMs: Math.round((performance.now() - startedAt) * 100) / 100,
      pool: {
        before: poolBefore,
        after: poolAfter,
      },
    }));
  }
}
