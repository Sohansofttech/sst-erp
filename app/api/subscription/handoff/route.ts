import { NextRequest, NextResponse } from "next/server";
import { requireInstitutionAdminSession } from "@/lib/security/admin-auth";
import { ForbiddenError, UnauthorizedError } from "@/lib/auth/session";
import { validateMutationOrigin } from "@/lib/security/csrf";
import { createBillingHandoff } from "@/lib/subscriptions/billing-handoff";
import { getSubscriptionPortalHandoffUrl } from "@/lib/subscriptions/portal-url";
import {
  classifyHandoffError,
  describeError,
  logHandoff,
  newHandoffCorrelationId,
} from "@/lib/subscriptions/handoff-diagnostics";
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
  const correlationId = newHandoffCorrelationId();
  const fail = (status: number, code: string, error: string) => {
    logHandoff("warn", "issue", correlationId, { code, status });
    return jsonResponse({ success: false, error, code, correlationId }, status);
  };
  try {
    const origin = validateMutationOrigin(req);
    if (!origin.valid) {
      return fail(403, "HANDOFF_ORIGIN_REJECTED", "Request origin is not allowed.");
    }

    const session = await requireInstitutionAdminSession(req);
    if (!session.passwordSig) {
      return fail(401, "HANDOFF_SESSION_STALE", "Authentication expired. Please sign in again before opening billing.");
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

    const redirectUrl = getSubscriptionPortalHandoffUrl(token);
    logHandoff("info", "issue", correlationId, {
      status: 200,
      institutionId: session.institutionId,
      targetOrigin: new URL(redirectUrl).origin,
    });
    return jsonResponse({ success: true, data: { redirectUrl }, correlationId });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return fail(401, "HANDOFF_AUTH_REQUIRED", "Authentication expired. Please sign in again.");
    }
    if (error instanceof ForbiddenError) {
      return fail(403, "HANDOFF_MEMBERSHIP_INVALID", error.message || "Institution membership not found.");
    }
    const failure = classifyHandoffError("issue", error, correlationId);
    logHandoff("error", "issue", correlationId, {
      code: failure.code,
      status: failure.status,
      ...describeError(error),
    });
    return jsonResponse(
      { success: false, error: failure.message, code: failure.code, correlationId },
      failure.status,
    );
  }
}
