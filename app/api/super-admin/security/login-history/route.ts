import { connection, NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { isMonitoredInstitutionId, listLoginHistory } from "@/lib/security/security-centre.service";
import { resolveDashboardDateRange } from "@/lib/super-admin/date-range";
import { handleSuperAdminApiError, PRIVATE_NO_STORE_HEADERS } from "@/lib/super-admin/api-response";

export async function GET(req: NextRequest) {
  await connection();
  try {
    await requireSuperAdmin();

    const { searchParams } = new URL(req.url);
    const institutionId = searchParams.get("institutionId")?.trim() || null;
    if (institutionId && !(await isMonitoredInstitutionId(institutionId))) {
      return NextResponse.json({ success: false, error: "Select an active institution from the registry." }, { status: 400, headers: PRIVATE_NO_STORE_HEADERS });
    }
    const statusRaw = (searchParams.get("status") ?? "ALL").toUpperCase();
    const status = statusRaw === "SUCCESS" || statusRaw === "FAILED" ? statusRaw : "ALL";
    const search = (searchParams.get("search") ?? "").trim();
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");
    const rangeParam = searchParams.get("range");
    const page = Math.max(1, Math.floor(Number(searchParams.get("page") || 1)) || 1);
    const pageSize = Math.min(100, Math.max(1, Math.floor(Number(searchParams.get("pageSize") || 20)) || 20));

    let from: Date | undefined;
    let until: Date | undefined;
    if (fromParam || toParam || rangeParam) {
      const resolved = resolveDashboardDateRange({
        range: rangeParam ?? "custom",
        from: fromParam,
        to: toParam,
      });
      if (!resolved.valid) {
        return NextResponse.json(
          { success: false, error: resolved.error },
          { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
        );
      }
      from = resolved.from;
      until = resolved.until;
    }

    const result = await listLoginHistory({
      institutionId,
      status,
      search,
      from,
      until,
      page,
      pageSize,
    });

    return NextResponse.json(
      { success: true, data: result },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    return handleSuperAdminApiError(err, "SecurityLoginHistoryAPI");
  }
}
