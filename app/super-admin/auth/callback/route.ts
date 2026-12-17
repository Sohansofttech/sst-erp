import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hasSuperAdminRole } from "@/lib/super-admin/authorization";
import { prisma } from "@/lib/super-admin/prisma";
import { getClientIp } from "@/lib/security/client-ip";
import { recordSecurityAuthEvent } from "@/lib/security/security-centre.service";
import { normalizePlatformAdminEmail } from "@/lib/super-admin/platform-admin-invitations";
import {
  getAdminMfaRecord,
  signMfaChallengeToken,
  MFA_CHALLENGE_COOKIE,
} from "@/lib/security/totp-mfa";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next");
  const destination =
    next &&
    (
      next === "/super-admin" ||
      next.startsWith("/super-admin/") ||
      next === "/subscriptions" ||
      next.startsWith("/subscriptions/")
    ) &&
    !next.startsWith("//")
      ? next
      : "/super-admin";
  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data?.user) {
      const verifiedAt = data.user.email_confirmed_at ?? data.user.confirmed_at;
      const userEmail = data.user.email ? normalizePlatformAdminEmail(data.user.email) : "";
      if (verifiedAt && userEmail) {
        const [platformUser, invitationAudit] = await Promise.all([
          prisma.platformUser.findUnique({ where: { id: data.user.id }, select: { id: true, email: true, emailVerifiedAt: true } }),
          prisma.platformAuditLog.findFirst({ where: { action: { in: ["PLATFORM_ADMIN_INVITED", "PLATFORM_ADMIN_INVITATION_PENDING"] }, entity: "User", entityId: data.user.id }, select: { id: true } }),
        ]);
        if (platformUser && normalizePlatformAdminEmail(platformUser.email) === userEmail && invitationAudit && !platformUser.emailVerifiedAt) {
          const acceptedAt = new Date(verifiedAt);
          await prisma.$transaction(async (tx) => {
            const updated = await tx.platformUser.updateMany({
              where: { id: data.user.id, email: platformUser.email, emailVerifiedAt: null },
              data: { emailVerifiedAt: acceptedAt },
            });
            if (updated.count === 1) {
              await tx.platformAuditLog.create({
                data: {
                  userId: data.user.id,
                  action: "PLATFORM_ADMIN_INVITATION_ACCEPTED",
                  entity: "User",
                  entityId: data.user.id,
                  result: "SUCCESS",
                  metadata: { email: userEmail, acceptedAt: acceptedAt.toISOString() },
                },
              });
            }
          });
        }
      }
      const isSuperAdmin = await hasSuperAdminRole(data.user.id);
      if (isSuperAdmin) {
        try {
          const mfaRecord = await getAdminMfaRecord(data.user.id);
          if (mfaRecord && mfaRecord.isEnrolled) {
            const challengeToken = await signMfaChallengeToken({
              userId: data.user.id,
              email: data.user.email || "",
            });
            await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
            const res = NextResponse.redirect(new URL("/super-admin/mfa/verify", request.url));
            res.cookies.set({
              name: MFA_CHALLENGE_COOKIE,
              value: challengeToken,
              httpOnly: true,
              secure: process.env.NODE_ENV === "production",
              sameSite: "lax",
              path: "/",
              maxAge: 300,
            });
            return res;
          }
        } catch (mfaErr) {
          console.error("[OAuth Callback] Database failure checking Super Admin MFA (failing closed):", mfaErr);
          await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
          return NextResponse.redirect(new URL("/super-admin/login?error=security_verification_failed", request.url));
        }
        // Count OAuth sign-ins only after the callback and any MFA challenge
        // gate have completed. MFA-protected sign-ins are recorded by verify.
        await recordSecurityAuthEvent({
          action: "SUPER_ADMIN_LOGIN",
          success: true,
          userId: data.user.id,
          email: data.user.email,
          role: "SUPER_ADMIN",
          ipAddress: getClientIp(request.headers),
          userAgent: request.headers.get("user-agent"),
          portal: "SUPER_ADMIN",
          metadata: { authMethod: "OAUTH" },
        });
      }
      return NextResponse.redirect(new URL(destination, request.url));
    }
  }
  return NextResponse.redirect(new URL("/super-admin/login?error=auth_callback", request.url));
}
