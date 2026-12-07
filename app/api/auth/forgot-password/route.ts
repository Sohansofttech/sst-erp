import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { signPasswordResetToken } from "@/lib/auth/jwt";
import { sendPasswordResetNotification, getAppBaseUrl } from "@/lib/services/email.service";
import { checkLoginRateLimit, recordFailedLogin } from "@/lib/security/login-rate-limiter";
import { getClientIp } from "@/lib/security/client-ip";

const GENERIC_RESPONSE_MESSAGE =
  "If an active account exists for this email address, verification instructions have been dispatched.";

// Isolated namespace so password-reset throttling never consumes the login bucket.
const RATE_LIMIT_NAMESPACE = "forgot-password";

export async function POST(req: NextRequest) {
  try {
    // Abuse throttling (reuses the existing login rate limiter under an isolated
    // namespace; per-IP to avoid targeted account lockout). Generic response is
    // preserved in all branches.
    const ip = getClientIp(req);
    const rate = await checkLoginRateLimit({ ip, namespace: RATE_LIMIT_NAMESPACE });
    if (!rate.allowed) {
      return NextResponse.json(
        { success: true, message: GENERIC_RESPONSE_MESSAGE },
        {
          status: 429,
          headers: rate.retryAfterSeconds
            ? { "Retry-After": String(rate.retryAfterSeconds) }
            : undefined,
        }
      );
    }
    // Count this request toward the isolated IP bucket to throttle repeated abuse.
    await recordFailedLogin({ ip, namespace: RATE_LIMIT_NAMESPACE });

    const body = await req.json().catch(() => ({}));
    const { email } = body;

    if (!email || typeof email !== "string" || !email.includes("@")) {
      return NextResponse.json(
        { success: false, error: "A valid email address is required." },
        { status: 400 }
      );
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await db.user.findFirst({
      where: { email: cleanEmail, isActive: true },
      select: { id: true, email: true, fullName: true, institutionId: true, passwordHash: true },
    });

    let resetToken: string | null = null;
    if (user) {
      resetToken = await signPasswordResetToken({
        userId: user.id,
        email: user.email,
        institutionId: user.institutionId || undefined,
        passwordHash: user.passwordHash,
      });

      // Log security event (Never log secret tokens in prod)
      try {
        await db.auditLog.create({
          data: {
            institutionId: user.institutionId || "",
            actorUserId: user.id,
            action: "PASSWORD_RESET_REQUESTED",
            entityType: "User",
            entityId: user.id,
          },
        });
      } catch {}

      // Dispatch branded password reset email via Option C engine
      try {
        const inst = user.institutionId
          ? await db.institution.findUnique({
              where: { id: user.institutionId },
              select: { name: true },
            })
          : null;

        const appUrl = getAppBaseUrl();
        if (!appUrl) {
          // Fail safe: never emit a localhost/relative reset link in production.
          console.error(
            "[ForgotPassword] App base URL is not configured; reset email was not sent. " +
              "Set NEXT_PUBLIC_APP_URL to the canonical HTTPS site URL."
          );
        } else {
          const resetUrl = `${appUrl}/forgot-password?token=${encodeURIComponent(resetToken)}`;

          await sendPasswordResetNotification(
            { email: user.email, name: user.fullName || undefined },
            {
              name: user.fullName || "User",
              resetUrl,
              institutionName: inst?.name || "SST-ERP Campus",
              expiresIn: "15 minutes",
              institutionId: user.institutionId || undefined,
            }
          );
        }
      } catch (mailErr: any) {
        console.warn("[ForgotPassword] Email dispatch warning:", mailErr.message);
      }
    }

    // Generic response to prevent account enumeration
    const responsePayload: any = {
      success: true,
      message: GENERIC_RESPONSE_MESSAGE,
    };

    // For local dev / verification convenience when SMTP is not configured
    if (process.env.NODE_ENV !== "production" && resetToken) {
      responsePayload.devToken = resetToken;
    }

    return NextResponse.json(responsePayload);
  } catch (error: any) {
    console.error("Forgot password error:", error);
    return NextResponse.json(
      { success: false, error: "An unexpected error occurred. Please try again." },
      { status: 500 }
    );
  }
}
