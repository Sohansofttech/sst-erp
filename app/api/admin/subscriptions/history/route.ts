import { NextRequest, NextResponse } from "next/server";
import { UnauthorizedError, ForbiddenError } from "@/lib/auth/session";
import { requireInstitutionAdminSession } from "@/lib/security/admin-auth";
import { getInstitutionBillingInvoices } from "@/lib/subscriptions/institution-billing-data";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0" },
  });
}

export async function GET(req: NextRequest) {
  try {
    const session = await requireInstitutionAdminSession(req);
    const invoices = await getInstitutionBillingInvoices(session.institutionId);
    return json({ success: true, data: { invoices } });
  } catch (error) {
    if (error instanceof UnauthorizedError) return json({ success: false, error: error.message }, 401);
    if (error instanceof ForbiddenError) return json({ success: false, error: error.message }, 403);
    console.error("[SubscriptionBilling] Invoice history failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return json({ success: false, error: "Invoice history could not be loaded." }, 500);
  }
}
