import { NextRequest } from "next/server";

export interface SecureCookieOptions {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax" | "strict" | "none";
  path: string;
  maxAge?: number;
  expires?: Date;
}

/**
 * Evaluates whether the connection is over HTTPS.
 * Ensures the Secure flag is set in production, staging, and preview environments
 * when requests arrive via TLS or HTTPS reverse proxies (e.g. x-forwarded-proto: https).
 */
export function isSecureConnection(req?: NextRequest): boolean {
  if (process.env.NODE_ENV === "production") {
    return true;
  }
  if (!req) {
    return false;
  }
  const forwardedProto = req.headers?.get("x-forwarded-proto");
  if (forwardedProto && forwardedProto.toLowerCase().includes("https")) {
    return true;
  }
  if (req.nextUrl?.protocol === "https:") {
    return true;
  }
  return false;
}

/**
 * Returns standardized cookie options with Secure flag active across all HTTPS environments.
 */
export function getSecureCookieOptions(
  req?: NextRequest,
  overrides?: Partial<SecureCookieOptions>
): SecureCookieOptions {
  return {
    httpOnly: true,
    secure: isSecureConnection(req),
    sameSite: "lax",
    path: "/",
    ...overrides,
  };
}
