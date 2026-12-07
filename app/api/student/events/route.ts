import { NextRequest, NextResponse } from "next/server";
import { requireRole, UnauthorizedError, ForbiddenError } from "@/lib/auth/session";
import { assertStudentPasswordChanged } from "@/lib/security/authorize";
import db from "@/lib/db";

export async function GET(req: NextRequest) {
  try {
    const session = await requireRole(req, ["STUDENT"]);
    assertStudentPasswordChanged(session);

    const events = await db.event.findMany({
      where: {
        institutionId: session.institutionId,
      },
      orderBy: { eventDate: "asc" },
      take: 100,
    });

    return NextResponse.json({
      success: true,
      data: events,
    }, {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    });
  } catch (err: any) {
    const status = err instanceof UnauthorizedError ? 401 : err instanceof ForbiddenError ? 403 : 500;
    return NextResponse.json({ success: false, error: err.message }, { status });
  }
}
