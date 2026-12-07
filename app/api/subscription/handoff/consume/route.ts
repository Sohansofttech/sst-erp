import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AUTH_COOKIE_NAME, SUPPORT_ACCESS_COOKIE_NAME, computePasswordSignature, signToken } from "@/lib/auth/jwt";
import { getSecureCookieOptions } from "@/lib/auth/cookies";
import { ForbiddenError } from "@/lib/auth/session";
import { assertInstitutionAdminMembership } from "@/lib/security/institution-admin";
import { isCanonicalHost } from "@/lib/security/canonical-domain";
import { validateMutationOrigin } from "@/lib/security/csrf";
import { resolveUserPermissionsFromDb } from "@/lib/security/rbac-server";
import { isInstitutionOperational } from "@/lib/services/institution-lifecycle";
import { hashBillingHandoffToken } from "@/lib/subscriptions/billing-handoff";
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
  try {
    if (!isTrustedOrigin(req)) {
      return jsonResponse({ success: false, error: "Request origin is not allowed." }, 403);
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return jsonResponse({ success: false, error: "Invalid handoff request." }, 400);
    }
    const parsed = requestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonResponse({ success: false, error: "Invalid or expired billing handoff." }, 401);
    }
    const tokenHash = hashBillingHandoffToken(parsed.data.token);
    if (!tokenHash) {
      return jsonResponse({ success: false, error: "Invalid or expired billing handoff." }, 401);
    }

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
      RETURNING "userId", "institutionId", "passwordSignature"
    `;
    const handoff = claimed[0];
    if (!handoff) {
      return jsonResponse({ success: false, error: "Invalid or expired billing handoff." }, 401);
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
    if (
      !user ||
      !user.isActive ||
      user.status !== "ACTIVE" ||
      (role !== "ADMIN" && role !== "INSTITUTION_ADMIN") ||
      user.institutionId !== handoff.institutionId ||
      !user.passwordHash ||
      computePasswordSignature(user.passwordHash) !== handoff.passwordSignature ||
      !(await isInstitutionOperational(handoff.institutionId))
    ) {
      return jsonResponse({ success: false, error: "Your institution billing access is no longer valid." }, 403);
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
    const sessionToken = await signToken(sessionUser);
    const response = jsonResponse({ success: true, data: { redirectUrl: "/subscriptions" } });
    const sessionCookieOptions = getSecureCookieOptions(req, { maxAge: 60 * 60 * 24 });
    response.cookies.set({
      name: AUTH_COOKIE_NAME,
      value: sessionToken,
      ...sessionCookieOptions,
    });
    response.cookies.set({
      name: "sst_session",
      value: sessionToken,
      ...sessionCookieOptions,
    });
    response.cookies.set({
      name: SUPPORT_ACCESS_COOKIE_NAME,
      value: "",
      ...getSecureCookieOptions(req, { expires: new Date(0) }),
    });
    response.cookies.set({ name: "sst_active_division", value: "", path: "/", maxAge: 0 });
    response.cookies.set({ name: "erp_active_division", value: "", path: "/", maxAge: 0 });
    return response;
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return jsonResponse({ success: false, error: error.message }, 403);
    }
    console.error("[BillingHandoff] Token consumption failed", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return jsonResponse({ success: false, error: "Could not complete the billing handoff." }, 500);
  }
}
