import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getSession, ForbiddenError } from "@/lib/auth/session";
import { resolveServerPortalBranding } from "@/lib/security/portal-page-guard";
import { resolveUserPermissionsFromDb } from "@/lib/security/rbac-server";
import db from "@/lib/db";

const SECURITY_ROLES = new Set(["SECURITY_GUARD", "SECURITY_SUPERVISOR"]);

/**
 * Server-side session and role guard for the dedicated /security/* portal.
 * - Verifies an active, signed session via the existing getSession flow.
 * - Restricts access to SECURITY_GUARD and SECURITY_SUPERVISOR roles only.
 * - Redirects other roles to their appropriate portal or login.
 */
export async function verifySecurityPageAccess() {
  await connection();
  let session;
  try {
    session = await getSession();
  } catch (error) {
    if (error instanceof ForbiddenError) {
      redirect("/login?error=institution_inactive");
    }
    throw error;
  }

  if (!session?.userId) {
    redirect("/login");
  }

  const role = (session.role || "").toUpperCase();
  if (!SECURITY_ROLES.has(role)) {
    redirect("/login?error=forbidden");
  }

  if (!session.institutionId) {
    redirect("/login?error=session_incomplete");
  }

  const [{ permissions }, dbUser] = await Promise.all([
    resolveUserPermissionsFromDb(session.userId, session.institutionId, role),
    db.user.findUnique({
      where: { id: session.userId },
      select: { fullName: true, email: true, avatarUrl: true },
    }),
  ]);

  const sessionClaims = session as typeof session & {
    jti?: string;
    iat?: number;
    exp?: number;
  };
  const fullName = dbUser?.fullName || session.fullName || "";
  const email = dbUser?.email || session.email || "";
  const branding = await resolveServerPortalBranding({
    userId: session.userId,
    fullName,
    email,
    role,
    institutionId: session.institutionId,
    fallbackName: session.institutionName,
    avatarUrl: dbUser?.avatarUrl ?? null,
    permissions,
    jti: sessionClaims.jti,
    iat: sessionClaims.iat,
    exp: sessionClaims.exp,
  });

  return {
    userId: session.userId,
    role,
    institutionId: session.institutionId,
    fullName,
    email,
    institutionName: branding?.institutionName || session.institutionName || "",
    branding,
  };
}

export { SECURITY_ROLES };
