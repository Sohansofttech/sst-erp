import { connection, NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { getDashboardSummary } from "@/lib/super-admin/dashboard";
import { resolveDashboardDateRange } from "@/lib/super-admin/date-range";
import {
  finishSuperAdminRequestTimer,
  startSuperAdminRequestTimer,
} from "@/lib/super-admin/performance";
import { randomUUID } from "node:crypto";

export async function GET(req: NextRequest) {
  const correlationId = randomUUID();
  const timer = startSuperAdminRequestTimer();
  try {
    await connection();
  } catch (err) {
    finishSuperAdminRequestTimer(correlationId, timer, 500);
    throw err;
  }

  let responseStatus = 500;
  try {
    await requireSuperAdmin();

    const { searchParams } = new URL(req.url);
    const rangeParam = searchParams.get("range");
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");

    const resolved = resolveDashboardDateRange({
      range: rangeParam,
      from: fromParam,
      to: toParam,
    });

    if (!resolved.valid) {
      const response = NextResponse.json(
        {
          success: false,
          error: resolved.error,
          code: "INVALID_DATE_RANGE",
        },
        {
          status: 400,
          headers: { "Cache-Control": "private, no-store" },
        }
      );
      responseStatus = response.status;
      return response;
    }

    const summary = await getDashboardSummary({
      from: resolved.from,
      until: resolved.until,
      range: resolved.range,
      fromStr: resolved.fromStr,
      toStr: resolved.toStr,
      correlationId,
    });

    const response = NextResponse.json(
      {
        success: true,
        data: summary,
        meta: {
          range: resolved.range,
          from: resolved.fromStr,
          to: resolved.toStr,
          granularity: resolved.granularity,
          generatedAt: new Date().toISOString(),
        },
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
    responseStatus = response.status;
    return response;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "";
    const isRedirect =
      typeof err === "object" &&
      err !== null &&
      "digest" in err &&
      typeof err.digest === "string" &&
      err.digest.startsWith("NEXT_REDIRECT");
    const isForbidden = message.includes("Super Admin access is required");
    const status = isRedirect ? 401 : isForbidden ? 403 : 500;

    if (status >= 500) {
      console.error("[SuperAdmin:DashboardAPI] Failed to load dashboard summary:", err);
    }

    const response = NextResponse.json(
      {
        success: false,
        error:
          status === 401
            ? "Authentication required."
            : status === 403
              ? "Super Admin access is required."
              : "Dashboard analytics could not be loaded. Check the database connection and try again.",
      },
      {
        status,
        headers: { "Cache-Control": "private, no-store" },
      }
    );
    responseStatus = response.status;
    return response;
  } finally {
    finishSuperAdminRequestTimer(correlationId, timer, responseStatus);
  }
}
