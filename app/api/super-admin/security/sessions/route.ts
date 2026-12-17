import { connection, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import {
  listActiveSecuritySessions,
  revokeAllAccountSessions,
  revokeSecuritySession,
} from "@/lib/security/session-registry";
import { isMonitoredInstitutionId } from "@/lib/security/security-centre.service";
import { handleSuperAdminApiError, PRIVATE_NO_STORE_HEADERS } from "@/lib/super-admin/api-response";

const revokeActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("revoke"),
    sessionId: z.string().min(1),
    targetUserId: z.string().min(1),
    source: z.enum(["ERP_SESSION", "TEACHER_PORTAL", "SUPPORT_ACCESS"]),
    reason: z.string().max(240).optional(),
  }),
  z.object({
    action: z.literal("revoke_all"),
    targetUserId: z.string().min(1),
    reason: z.string().max(240).optional(),
  }),
]);

export async function GET(req: NextRequest) {
  await connection();
  try {
    await requireSuperAdmin();

    const { searchParams } = new URL(req.url);
    const institutionId = searchParams.get("institutionId")?.trim() || null;
    if (institutionId && !(await isMonitoredInstitutionId(institutionId))) {
      return NextResponse.json({ success: false, error: "Select an active institution from the registry." }, { status: 400, headers: PRIVATE_NO_STORE_HEADERS });
    }
    const search = (searchParams.get("search") ?? "").trim();
    const page = Math.max(1, Math.floor(Number(searchParams.get("page") || 1)) || 1);
    const pageSize = Math.min(100, Math.max(1, Math.floor(Number(searchParams.get("pageSize") || 20)) || 20));

    const result = await listActiveSecuritySessions({
      institutionId,
      search,
      page,
      pageSize,
    });

    return NextResponse.json(
      { success: true, data: result },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    return handleSuperAdminApiError(err, "SecuritySessionsGET");
  }
}

export async function POST(req: NextRequest) {
  await connection();
  try {
    const actor = await requireSuperAdmin();
    const raw = await req.json().catch(() => null);
    const parsed = revokeActionSchema.safeParse(raw);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? "Invalid session revocation request." },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    if (parsed.data.action === "revoke") {
      const outcome = await revokeSecuritySession({
        sessionId: parsed.data.sessionId,
        targetUserId: parsed.data.targetUserId,
        source: parsed.data.source,
        actorId: actor.id,
        reason: parsed.data.reason,
      });

      if (!outcome.revoked) {
        return NextResponse.json(
          { success: false, error: "Session not found or already revoked." },
          { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
        );
      }

      return NextResponse.json(
        {
          success: true,
          message: "Session revoked successfully and recorded in the security audit log.",
          data: outcome,
        },
        { headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const outcome = await revokeAllAccountSessions({
      targetUserId: parsed.data.targetUserId,
      actorId: actor.id,
      reason: parsed.data.reason,
    });

    return NextResponse.json(
      {
        success: true,
        message: `Revoked ${outcome.revokedCount} session(s) for account and recorded in audit log.`,
        data: outcome,
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    return handleSuperAdminApiError(err, "SecuritySessionsPOST");
  }
}
