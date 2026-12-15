import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { computePasswordSignature, signToken } from "@/lib/auth/jwt";
import { BILLING_SESSION_COOKIE_NAME } from "@/lib/auth/billing-session";
import { getSecureCookieOptions } from "@/lib/auth/cookies";
import { ForbiddenError, getSession } from "@/lib/auth/session";
import { assertInstitutionAdminMembership } from "@/lib/security/institution-admin";
import { isCanonicalHost } from "@/lib/security/canonical-domain";
import { validateMutationOrigin } from "@/lib/security/csrf";
import { resolveUserPermissionsFromDb } from "@/lib/security/rbac-server";
import { isInstitutionOperational } from "@/lib/services/institution-lifecycle";
import { hashBillingHandoffToken } from "@/lib/subscriptions/billing-handoff";
import {
  classifyHandoffError,
  describeError,
  logHandoff,
  newHandoffCorrelationId,
} from "@/lib/subscriptions/handoff-diagnostics";
import { SessionUser } from "@/types";
import db from "@/lib/db";

const requestSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});

function isTrustedOrigin(req: NextRequest) {
  if (!validateMutationOrigin(req).valid) return false;
  const hostHeader = (
    req.headers.get("x-forwarded-host") ||
    req.headers.get("host") ||
    req.nextUrl.host
  );
  let hostname: string;
  try {
    hostname = new URL(`http://${hostHeader}`).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (process.env.NODE_ENV === "production") {
    return isCanonicalHost(hostname);
  }
  return ["localhost", "127.0.0.1", "::1"].includes(hostname);
}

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
  const fail = (status: number, code: string, error: string, details: Record<string, string | undefined> = {}) => {
    logHandoff("warn", "consume", correlationId, { code, status, ...details });
    return jsonResponse({ success: false, error, code, correlationId }, status);
  };
  try {
    if (!isTrustedOrigin(req)) {
      return fail(403, "HANDOFF_ORIGIN_REJECTED", "Request origin is not allowed.");
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return fail(400, "HANDOFF_BAD_REQUEST", "Invalid handoff request.");
    }
    const parsed = requestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return fail(401, "HANDOFF_TOKEN_MALFORMED", "The billing handoff link is malformed. Return to your institution portal and try again.");
    }
    const tokenHash = hashBillingHandoffToken(parsed.data.token);
    if (!tokenHash) {
      return fail(401, "HANDOFF_TOKEN_MALFORMED", "The billing handoff link is malformed. Return to your institution portal and try again.");
    }

    const existingSession = await getSession(req);
    const claimed = await db.$queryRaw<Array<{
      userId: string;
      institutionId: string;
      passwordSignature: string;
    }>>`
      UPDATE "BillingHandoff"
      SET "consumedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
      WHERE "tokenHash" = ${tokenHash}
        AND "consumedAt" IS NULL
        AND "expiresAt" > CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
        AND (${existingSession?.userId ?? null}::text IS NULL
          OR ("userId" = ${existingSession?.userId ?? null}
            AND "institutionId" = ${existingSession?.institutionId ?? null}))
      RETURNING "userId", "institutionId", "passwordSignature"
    `;
    const handoff = claimed[0];
    if (!handoff) {
      return fail(401, "HANDOFF_TOKEN_EXPIRED_OR_USED", "The billing handoff is expired, already used, or belongs to a different signed-in account. Return to your institution portal and try again.");
    }

    const user = await db.user.findUnique({
      where: { id: handoff.userId },
      select: {
        id: true,
        email: true,
        name: true,
        fullName: true,
        role: true,
        institutionId: true,
        passwordHash: true,
        isActive: true,
        status: true,
      },
    });
    const role = (user?.role || "").toUpperCase();
    if (!user || !user.isActive || user.status !== "ACTIVE") {
      return fail(403, "HANDOFF_USER_INACTIVE", "Your account is no longer active.");
    }
    if (role !== "ADMIN" && role !== "INSTITUTION_ADMIN") {
      return fail(403, "HANDOFF_ROLE_INVALID", "Your account is not an Institution Admin.");
    }
    if (user.institutionId !== handoff.institutionId) {
      return fail(403, "HANDOFF_MEMBERSHIP_INVALID", "Institution membership not found for this account.");
    }
    if (!user.passwordHash || computePasswordSignature(user.passwordHash) !== handoff.passwordSignature) {
      return fail(401, "HANDOFF_SESSION_STALE", "Authentication expired because your password or session changed. Sign in again.");
    }
    if (!(await isInstitutionOperational(handoff.institutionId))) {
      return fail(403, "HANDOFF_INSTITUTION_INACTIVE", "This institution is not currently operational.");
    }
    await assertInstitutionAdminMembership(
      { email: user.email, userInstitutionId: user.institutionId },
      handoff.institutionId,
    );
    const institution = await db.institution.findUnique({
      where: { id: handoff.institutionId },
      select: { name: true, code: true, slug: true },
    });
    const { assignedRoles, permissions } = await resolveUserPermissionsFromDb(
      user.id,
      handoff.institutionId,
      role,
    );
    const sessionUser: SessionUser = {
      userId: user.id,
      email: user.email,
      fullName: user.fullName || user.name || "",
      name: user.fullName || user.name || "",
      role,
      institutionId: handoff.institutionId,
      institutionName: institution?.name || "",
      institutionCode: institution?.code || null,
      institutionSlug: institution?.slug || null,
      assignedRoles,
      permissions,
      passwordSig: handoff.passwordSignature,
    };
    const sessionToken = await signToken(sessionUser, { expiresIn: "8h" });
    const response = jsonResponse({ success: true, data: { redirectUrl: "/subscriptions/plans" }, correlationId });
    // Only the billing cookie is written: on localhost the ERP (3001) and the
    // Subscription Center (3000) share cookies, so ERP session cookies must stay untouched.
    response.cookies.set({
      name: BILLING_SESSION_COOKIE_NAME,
      value: sessionToken,
      ...getSecureCookieOptions(req, { maxAge: 60 * 60 * 8 }),
    });
    logHandoff("info", "consume", correlationId, { status: 200, institutionId: handoff.institutionId });
    return response;
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return fail(403, "HANDOFF_MEMBERSHIP_INVALID", error.message || "Institution membership not found.");
    }
    const failure = classifyHandoffError("consume", error, correlationId);
    logHandoff("error", "consume", correlationId, {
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
