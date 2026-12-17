
import { AdminDashboard } from "@/components/super-admin/admin-dashboard";
import { getDashboardSummary } from "@/lib/super-admin/dashboard";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { resolveDashboardDateRange } from "@/lib/super-admin/date-range";
import { SuperAdminDashboardSkeleton } from "@/components/super-admin/dashboard-skeletons";
import { connection } from "next/server";
import { Suspense } from "react";
import { randomUUID } from "node:crypto";
import { scheduleSuperAdminPageTiming, startSuperAdminTimer } from "@/lib/super-admin/performance";

export const instant = false;

type DashboardSearchParams = Promise<{
  from?: string | string[];
  to?: string | string[];
  range?: string | string[];
}>;

type DashboardFilter = {
  from: Date;
  until: Date;
  range: "7d" | "30d" | "90d" | "12m" | "custom";
  fromStr: string;
  toStr: string;
};

async function DashboardContent({
  searchParams,
}: {
  searchParams: DashboardSearchParams;
}) {
  await connection();
  const correlationId = randomUUID();
  const pageStartedAt = startSuperAdminTimer();
  scheduleSuperAdminPageTiming(correlationId, "dashboard", pageStartedAt);

  // Preserve Super Admin authorization.
  await requireSuperAdmin();

  const params = await searchParams;

  const range = Array.isArray(params.range)
    ? params.range[0]
    : params.range;

  const fromInput = Array.isArray(params.from)
    ? params.from[0]
    : params.from;

  const toInput = Array.isArray(params.to)
    ? params.to[0]
    : params.to;

  const resolved = resolveDashboardDateRange({
    range,
    from: fromInput,
    to: toInput,
  });

  let summary = null;
  let unavailable = false;
  let initialError: string | null = null;

  const loadSummary = async (filter: DashboardFilter) => {
    return getDashboardSummary({ ...filter, correlationId });
  };

  if (!resolved.valid) {
    initialError = resolved.error;

    // Load default 12-month summary to keep the dashboard usable.
    const fallbackRange = resolveDashboardDateRange({
      range: "12m",
    });

    if (fallbackRange.valid) {
      try {
        summary = await loadSummary({
          from: fallbackRange.from,
          until: fallbackRange.until,
          range: fallbackRange.range,
          fromStr: fallbackRange.fromStr,
          toStr: fallbackRange.toStr,
        });
      } catch (err: unknown) {
        console.error(
          "[SuperAdmin Dashboard] Fallback load failed:",
          err instanceof Error ? err.message : err
        );

        unavailable = true;
      }
    }
  } else {
    try {
      summary = await loadSummary({
        from: resolved.from,
        until: resolved.until,
        range: resolved.range,
        fromStr: resolved.fromStr,
        toStr: resolved.toStr,
      });
    } catch (err: unknown) {
      console.error(
        "[SuperAdmin Dashboard] Failed to load dashboard summary:",
        err instanceof Error ? err.message : err
      );

      unavailable = true;
      initialError =
        "Database connection unavailable while loading dashboard metrics.";
    }
  }

  return (
    <AdminDashboard
      summary={summary}
      initialLoadedAt={summary ? new Date().toISOString() : null}
      unavailable={unavailable}
      initialError={initialError}
      filters={{
        from: resolved.fromStr,
        to: resolved.toStr,
        range: resolved.range,
      }}
    />
  );
}

export default function AdminPage({
  searchParams,
}: {
  searchParams: DashboardSearchParams;
}) {
  return (
    <Suspense fallback={<SuperAdminDashboardSkeleton />}>
      <DashboardContent searchParams={searchParams} />
    </Suspense>
  );
}
