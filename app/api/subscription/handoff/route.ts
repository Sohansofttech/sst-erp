import { NextRequest, NextResponse } from "next/server";
import { requireInstitutionAdminSession } from "@/lib/security/admin-auth";
import { ForbiddenError, UnauthorizedError } from "@/lib/auth/session";
import { validateMutationOrigin } from "@/lib/security/csrf";
import { createBillingHandoff } from "@/lib/subscriptions/billing-handoff";
import { getSubscriptionPortalHandoffUrl } from "@/lib/subscriptions/portal-url";
import db from "@/lib/db";

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export async function POST(req: NextRequest) {
  try {
    if (!validateMutationOrigin(req).valid) {
      return jsonResponse({ success: false, error: "Request origin is not allowed." }, 403);
    }

    const session = await requireInstitutionAdminSession(req);
    if (!session.passwordSig) {
      return jsonResponse({ success: false, error: "Please sign in again before opening billing." }, 401);
    }

    const { token, tokenHash, expiresAt } = createBillingHandoff();
    await db.billingHandoff.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await db.billingHandoff.create({
      data: {
        tokenHash,
        userId: session.userId,
        institutionId: session.institutionId,
        passwordSignature: session.passwordSig,
        expiresAt,
      },
    });

    return jsonResponse({
      success: true,
      data: { redirectUrl: getSubscriptionPortalHandoffUrl(token) },
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return jsonResponse({ success: false, error: error.message }, 401);
    }
    if (error instanceof ForbiddenError) {
      return jsonResponse({ success: false, error: error.message }, 403);
    }
    console.error("[BillingHandoff] Token issuance failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return jsonResponse({ success: false, error: "Could not securely open the Subscription Center." }, 500);
  }
}
