import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getSession, ForbiddenError } from "@/lib/auth/session";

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

  return {
    userId: session.userId,
    role,
    institutionId: session.institutionId,
    fullName: session.fullName || "",
    email: session.email || "",
    institutionName: session.institutionName || "",
  };
}

export { SECURITY_ROLES };
