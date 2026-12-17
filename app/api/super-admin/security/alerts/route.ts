import { connection, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import {
  acknowledgeSuspiciousAlert,
  isMonitoredInstitutionId,
  listSuspiciousAlerts,
} from "@/lib/security/security-centre.service";
import { resolveDashboardDateRange } from "@/lib/super-admin/date-range";
import { handleSuperAdminApiError, PRIVATE_NO_STORE_HEADERS } from "@/lib/super-admin/api-response";

const acknowledgeSchema = z.object({
  alertId: z.string().min(1),
  note: z.string().max(300).optional(),
});

export async function GET(req: NextRequest) {
  await connection();
  try {
    await requireSuperAdmin();

    const { searchParams } = new URL(req.url);
    const institutionId = searchParams.get("institutionId")?.trim() || null;
    if (institutionId && !(await isMonitoredInstitutionId(institutionId))) {
      return NextResponse.json({ success: false, error: "Select an active institution from the registry." }, { status: 400, headers: PRIVATE_NO_STORE_HEADERS });
    }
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

    const alerts = await listSuspiciousAlerts({
      institutionId,
      from,
      until,
    });

    return NextResponse.json(
      { success: true, data: { alerts, total: alerts.length } },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    return handleSuperAdminApiError(err, "SecurityAlertsGET");
  }
}

export async function POST(req: NextRequest) {
  await connection();
  try {
    const actor = await requireSuperAdmin();
    const raw = await req.json().catch(() => null);
    const parsed = acknowledgeSchema.safeParse(raw);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? "Invalid alert acknowledgment request." },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    await acknowledgeSuspiciousAlert({
      alertId: parsed.data.alertId,
      actorId: actor.id,
      actorEmail: actor.email,
      note: parsed.data.note,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Security alert acknowledged and audited.",
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    return handleSuperAdminApiError(err, "SecurityAlertsPOST");
  }
}
