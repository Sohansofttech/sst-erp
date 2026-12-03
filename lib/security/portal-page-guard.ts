import { redirect } from "next/navigation";
import { connection } from "next/server";
import db from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { computePasswordSignature } from "@/lib/auth/jwt";
import {
  getPortalLoginPath,
  getPortalRedirectTarget,
  verifyPortalPageAccessWithDeps,
  type PortalAuthContext,
  type PortalGuardSession,
  type PortalGuardUserRecord,
  type PortalPageGuardDeps,
  type PortalRole,
} from "./portal-page-guard-core";

export {
  getPortalLoginPath,
  getPortalRedirectTarget,
  verifyPortalPageAccessWithDeps,
  type PortalAuthContext,
  type PortalGuardSession,
  type PortalGuardUserRecord,
  type PortalPageGuardDeps,
  type PortalRole,
};

/**
 * Server-side session, live DB account, password signature, and role guard
 * for dedicated /student/* and /parent/* portals.
 */
export async function verifyPortalPageAccess(
  requiredRole: PortalRole
): Promise<PortalAuthContext | null> {
  return verifyPortalPageAccessWithDeps(requiredRole, {
    connection,
    getSession,
    findUserById: (userId) =>
      db.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          institutionId: true,
          isActive: true,
          status: true,
          passwordHash: true,
        },
      }),
    computePasswordSignature,
    redirect,
  });
}
