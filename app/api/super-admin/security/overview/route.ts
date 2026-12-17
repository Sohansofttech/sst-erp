import { connection, NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { getSecurityOverview, isMonitoredInstitutionId } from "@/lib/security/security-centre.service";
import { resolveDashboardDateRange } from "@/lib/super-admin/date-range";
import { handleSuperAdminApiError, PRIVATE_NO_STORE_HEADERS } from "@/lib/super-admin/api-response";
import { measureSecurityTiming } from "@/lib/security/security-timing";

export async function GET(req: NextRequest) {
  await connection();
  try {
    await measureSecurityTiming("route.requireSuperAdmin", () => requireSuperAdmin());

    const { searchParams } = new URL(req.url);
    const institutionId = searchParams.get("institutionId")?.trim() || null;
    if (institutionId && !(await isMonitoredInstitutionId(institutionId))) {
      return NextResponse.json({ success: false, error: "Select an active institution from the registry." }, { status: 400, headers: PRIVATE_NO_STORE_HEADERS });
    }
    const range = searchParams.get("range");
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    if (range === "custom" || from || to) {
      const resolved = resolveDashboardDateRange({ range: range ?? "custom", from, to });
      if (!resolved.valid) {
        return NextResponse.json(
          { success: false, error: resolved.error },
          { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
        );
      }
    }

    const overview = await measureSecurityTiming("route.getSecurityOverview.total", () => getSecurityOverview({
      institutionId,
      range,
      from,
      to,
    }));

    return NextResponse.json(
      { success: true, data: overview },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    return handleSuperAdminApiError(err, "SecurityOverviewAPI");
  }
}
