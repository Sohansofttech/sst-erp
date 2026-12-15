import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import {
  getSuperAdminSupportNotifications,
  markSuperAdminSupportNotificationRead,
} from "@/lib/super-admin/support-notifications";

const noStore = { "Cache-Control": "private, no-store" };

function failureResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const isRedirect =
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof error.digest === "string" &&
    error.digest.startsWith("NEXT_REDIRECT");
  const isForbidden = message.includes("Super Admin access is required");
  const status = isRedirect ? 401 : isForbidden ? 403 : 500;
  if (status === 500) {
    console.error("[SuperAdmin:SupportNotifications] Request failed:", error);
  }
  return NextResponse.json(
    { success: false, error: status === 500 ? "Notifications could not be loaded." : "Super Admin access is required." },
    { status, headers: noStore },
  );
}

export async function GET() {
  try {
    const actor = await requireSuperAdmin();
    if (!actor.id) {
      return NextResponse.json({ success: false, error: "A verified platform identity is required." }, { status: 403, headers: noStore });
    }
    const data = await getSuperAdminSupportNotifications(actor.id);
    return NextResponse.json({ success: true, ...data }, { headers: noStore });
  } catch (error) {
    return failureResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireSuperAdmin();
    if (!actor.id) {
      return NextResponse.json({ success: false, error: "A verified platform identity is required." }, { status: 403, headers: noStore });
    }
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, error: "A valid JSON request body is required." }, { status: 400, headers: noStore });
    }
    const input = z.object({ ticketId: z.uuid() }).safeParse(body);
    if (!input.success) {
      return NextResponse.json({ success: false, error: "A valid support ticket is required." }, { status: 400, headers: noStore });
    }
    const marked = await markSuperAdminSupportNotificationRead(actor.id, input.data.ticketId);
    if (!marked) {
      return NextResponse.json({ success: false, error: "The support notification was not found." }, { status: 404, headers: noStore });
    }
    return NextResponse.json({ success: true }, { headers: noStore });
  } catch (error) {
    return failureResponse(error);
  }
}
