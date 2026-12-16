import { redirect } from "next/navigation";
import { connection } from "next/server";
import db from "@/lib/db";
import { getSession } from "@/lib/auth/session";
import { computePasswordSignature } from "@/lib/auth/jwt";
import { getClientSessionIdentity } from "@/lib/auth/client-session";
import { resolveInstitutionBranding } from "@/lib/services/institution-branding.service";
import type { PortalBrandingSnapshot } from "@/components/layout/PortalBrandingProvider";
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

export async function resolveServerPortalBranding(params: {
  userId: string;
  fullName: string;
  email: string;
  role: string;
  institutionId?: string | null;
  fallbackName?: string | null;
  avatarUrl?: string | null;
  permissions?: string[] | null;
  jti?: string;
  iat?: number;
  exp?: number;
}): Promise<PortalBrandingSnapshot | null> {
  if (!params.institutionId) return null;
  const rawRole = (params.role || "").toUpperCase();
  if (
    rawRole !== "STUDENT" &&
    rawRole !== "PARENT" &&
    rawRole !== "GUARDIAN" &&
    rawRole !== "SECURITY_GUARD" &&
    rawRole !== "SECURITY_SUPERVISOR"
  ) {
    return null;
  }

  try {
    const resolved = await resolveInstitutionBranding(
      params.institutionId,
      params.fallbackName
    );
    const portalRole: PortalBrandingSnapshot["role"] =
      rawRole === "STUDENT"
        ? "STUDENT"
        : rawRole === "SECURITY_GUARD" || rawRole === "SECURITY_SUPERVISOR"
          ? rawRole
          : "PARENT";
    return {
      institutionId: resolved.institutionId,
      fullName: params.fullName,
      email: params.email,
      role: portalRole,
      institutionName: resolved.displayName,
      institutionType: resolved.institutionType,
      institutionCode: resolved.code,
      institutionLogo: resolved.logoUrl,
      avatarUrl: params.avatarUrl ?? null,
      themeConfig: resolved.themeConfig,
      sessionIdentity: getClientSessionIdentity({
        userId: params.userId,
        email: params.email,
        jti: params.jti,
        iat: params.iat,
        exp: params.exp,
        institutionId: resolved.institutionId,
        role: rawRole,
        permissions: params.permissions ?? undefined,
      }),
    };
  } catch (err) {
    console.warn("[PortalPageGuard] Branding resolution fallback:", err);
    return null;
  }
}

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
          avatarUrl: true,
        },
      }),
    findStudentInstitutionByUserId: async (userId) => {
      const student = await db.student.findUnique({
        where: { userId },
        select: { institutionId: true },
      });
      return student?.institutionId ?? null;
    },
    computePasswordSignature,
    redirect,
    resolveBranding: resolveServerPortalBranding,
  });
}
