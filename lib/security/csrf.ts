import { type NextRequest } from "next/server";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Exempt webhook and public routes that legitimately accept cross-origin or server-to-server POST requests.
 */
const EXEMPT_PREFIXES = [
  "/api/webhooks/",
  "/api/payments/razorpay/webhook",
  "/api/billing/webhook",
  "/api/subscriptions/webhook",
  "/api/v2/device/events",
];

const EXEMPT_EXACT_PATHS = new Set([
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/otp/send",
  "/api/auth/otp/verify",
  "/api/auth/otp/resend",
  "/api/auth/google/callback",
  "/api/auth/google/authorize",
  "/api/auth/setup-password",
  "/api/auth/reset-password",
  "/api/auth/forgot-password",
  "/api/super-admin/auth/callback",
]);

function normalizeHost(host: string | null | undefined): string | null {
  if (!host) return null;
  const clean = host.trim().toLowerCase();
  // Strip standard port if 80 or 443
  return clean.replace(/:(80|443)$/, "");
}

function extractOriginHost(originHeader: string | null | undefined): string | null {
  if (!originHeader) return null;
  try {
    const parsed = new URL(originHeader);
    return normalizeHost(parsed.host);
  } catch {
    return null;
  }
}

function extractRefererHost(refererHeader: string | null | undefined): string | null {
  if (!refererHeader) return null;
  try {
    const parsed = new URL(refererHeader);
    return normalizeHost(parsed.host);
  } catch {
    return null;
  }
}

export function isExemptCsrfRoute(pathname: string): boolean {
  if (EXEMPT_EXACT_PATHS.has(pathname)) {
    return true;
  }
  for (const prefix of EXEMPT_PREFIXES) {
    if (pathname.startsWith(prefix)) {
      return true;
    }
  }
  // Campus portal auth endpoints (e.g. /api/campus/:slug/auth/login)
  if (pathname.endsWith("/auth/login") || pathname.endsWith("/auth/logout")) {
    return true;
  }
  return false;
}

export interface CsrfValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Validates the Origin and Referer of state-changing mutation requests against the target Host.
 * Applies to POST, PUT, PATCH, and DELETE requests targeting /api/* endpoints.
 */
export function validateMutationOrigin(request: NextRequest): CsrfValidationResult {
  const method = request.method.toUpperCase();

  // 1. Safe HTTP methods are exempt from CSRF origin checks
  if (SAFE_METHODS.has(method)) {
    return { valid: true };
  }

  const { pathname } = request.nextUrl;

  // 2. Exempt webhooks, device sync, and unauthenticated public auth routes
  if (isExemptCsrfRoute(pathname)) {
    return { valid: true };
  }

  // 3. Resolve request target host
  const requestHost =
    normalizeHost(request.headers.get("x-forwarded-host")) ||
    normalizeHost(request.headers.get("x-tenant-hostname")) ||
    normalizeHost(request.headers.get("host")) ||
    normalizeHost(request.nextUrl.host);

  const secFetchSite = request.headers.get("sec-fetch-site")?.toLowerCase().trim();

  // 4. Validate Origin header if present
  const originHeader = request.headers.get("origin");
  const originHost = extractOriginHost(originHeader);

  if (originHeader) {
    if (!originHost) {
      return { valid: false, reason: "Malformed Origin header." };
    }

    if (requestHost && originHost === requestHost) {
      return { valid: true };
    }

    // Allow same base domain for tenant subdomains (e.g. school1.sst-erp.com to api.sst-erp.com)
    if (
      requestHost &&
      originHost.endsWith(".sst-erp.com") &&
      requestHost.endsWith(".sst-erp.com")
    ) {
      return { valid: true };
    }

    // If sec-fetch-site indicates cross-site and origin does not match requestHost
    if (secFetchSite === "cross-site") {
      return {
        valid: false,
        reason: `Untrusted cross-site mutation attempt from origin "${originHost}" to host "${requestHost}".`,
      };
    }

    return {
      valid: false,
      reason: `Origin mismatch: expected "${requestHost}", received "${originHost}".`,
    };
  }

  // 5. If Origin is missing, evaluate Referer header
  const refererHeader = request.headers.get("referer");
  const refererHost = extractRefererHost(refererHeader);

  if (refererHeader) {
    if (!refererHost) {
      return { valid: false, reason: "Malformed Referer header." };
    }

    if (requestHost && refererHost === requestHost) {
      return { valid: true };
    }

    if (
      requestHost &&
      refererHost.endsWith(".sst-erp.com") &&
      requestHost.endsWith(".sst-erp.com")
    ) {
      return { valid: true };
    }

    return {
      valid: false,
      reason: `Referer mismatch: expected "${requestHost}", received "${refererHost}".`,
    };
  }

  // 6. If neither Origin nor Referer is present:
  // If sec-fetch-site explicitly declares cross-site, reject
  if (secFetchSite === "cross-site") {
    return { valid: false, reason: "Cross-site request explicitly declared without trusted origin." };
  }

  // Same-origin or direct same-site requests without origin/referer (e.g. mobile app, native API client)
  return { valid: true };
}
