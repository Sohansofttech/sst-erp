import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  checkPublicVerifyRateLimit,
  extractPublicVerifyClientIp,
} from "@/lib/security/public-verify-rate-limit";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Origin",
  "X-Robots-Tag": "noindex, nofollow",
};

export async function GET(req: NextRequest) {
  const clientIp = extractPublicVerifyClientIp(req);
  const maxRequests =
    Number(process.env.PUBLIC_VERIFY_MAX_PER_MINUTE || "30") || 30;
  const limit = checkPublicVerifyRateLimit(clientIp, {
    maxRequests: Math.max(5, maxRequests),
  });

  if (!limit.allowed) {
    return NextResponse.json(
      {
        success: false,
        verified: false,
        error: "Too many verification requests. Please wait before trying again.",
      },
      {
        status: 429,
        headers: {
          ...NO_STORE_HEADERS,
          "Retry-After": String(limit.retryAfterSeconds),
        },
      }
    );
  }

  const rawQuery =
    req.nextUrl.searchParams.get("query") ||
    req.nextUrl.searchParams.get("code") ||
    req.nextUrl.searchParams.get("cert") ||
    req.nextUrl.searchParams.get("certificateNumber") ||
    "";

  const query = rawQuery.trim();
  if (query.length < 3 || query.length > 120) {
    return NextResponse.json(
      {
        success: false,
        verified: false,
        error: "Provide a valid certificate number or verification code (minimum 3 characters).",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const cert = await db.issuedCertificate.findFirst({
      where: {
        OR: [
          { certificateNumber: { equals: query, mode: "insensitive" } },
          { verificationCode: { equals: query, mode: "insensitive" } },
        ],
      },
      select: {
        certificateNumber: true,
        verificationCode: true,
        certificateType: true,
        title: true,
        issuedAt: true,
        status: true,
        isRevoked: true,
        student: {
          select: {
            fullName: true,
            firstName: true,
            lastName: true,
          },
        },
        institution: {
          select: {
            name: true,
          },
        },
      },
    });

    if (!cert) {
      return NextResponse.json(
        {
          success: false,
          verified: false,
          error: "No issued certificate matched the provided certificate number or verification code.",
        },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const isRevoked = Boolean(
      cert.isRevoked || String(cert.status || "").toUpperCase() === "REVOKED"
    );
    const recipientName =
      cert.student?.fullName ||
      [cert.student?.firstName, cert.student?.lastName].filter(Boolean).join(" ").trim() ||
      "Verified Recipient";

    return NextResponse.json(
      {
        success: true,
        verified: !isRevoked,
        data: {
          certificate: {
            certificateNumber: cert.certificateNumber,
            verificationCode: cert.verificationCode,
            certificateType: cert.certificateType,
            title: cert.title,
            recipientName,
            institutionName: cert.institution?.name || "Issuing Institution",
            issuedDate: cert.issuedAt ? cert.issuedAt.toISOString() : null,
            status: isRevoked ? "REVOKED" : "ACTIVE",
            isRevoked,
          },
          verified: !isRevoked,
        },
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error("[GET /api/public/certificates/verify] lookup error:", error);
    return NextResponse.json(
      {
        success: false,
        verified: false,
        error: "Verification service is temporarily unavailable.",
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
