import { connection, NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import {
  formatSecurityAuditCsv,
  isMonitoredInstitutionId,
  listSecurityAuditLogs,
} from "@/lib/security/security-centre.service";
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
    const categoryRaw = (searchParams.get("category") ?? "SECURITY").toUpperCase();
    const category = categoryRaw === "ALL" ? "ALL" : "SECURITY";
    const search = (searchParams.get("search") ?? "").trim();
    const format = (searchParams.get("format") ?? "json").toLowerCase();
    const rangeParam = searchParams.get("range");
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");

    let from: Date | undefined;
    let until: Date | undefined;
    if (rangeParam || fromParam || toParam) {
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

    const page = format === "csv" ? 1 : Math.max(1, Math.floor(Number(searchParams.get("page") || 1)) || 1);
    const pageSize =
      format === "csv"
        ? 200
        : Math.min(100, Math.max(1, Math.floor(Number(searchParams.get("pageSize") || 25)) || 25));

    const result = await listSecurityAuditLogs({
      institutionId,
      category,
      search,
      from,
      until,
      page,
      pageSize,
    });

    if (format === "csv") {
      const csv = formatSecurityAuditCsv(result.entries);
      const stamp = new Date().toISOString().slice(0, 10);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          ...PRIVATE_NO_STORE_HEADERS,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="sst-erp-security-audit-${stamp}.csv"`,
        },
      });
    }

    return NextResponse.json(
      { success: true, data: result },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    return handleSuperAdminApiError(err, "SecurityAuditReportsGET");
  }
}
