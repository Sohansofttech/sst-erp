import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import { apiErrorResponse } from "@/lib/api/response";
import {
  detectTransportSchemaCapabilities,
  buildTransportAllocationSelect,
} from "@/lib/services/transport.service";
import db from "@/lib/db";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    const requestedStudentId = url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { studentId } = await authorizeStudentOrParentAccess(session, requestedStudentId);
    const caps = await detectTransportSchemaCapabilities();

    const transport = await db.transportAllocation.findUnique({
      where: { studentId },
      select: buildTransportAllocationSelect(caps),
    });

    return NextResponse.json({
      success: true,
      data: transport,
    }, {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    });
  } catch (err: any) {
    return apiErrorResponse(err, "Failed to load transport allocation.");
  }
}
