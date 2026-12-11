import { NextResponse } from "next/server";

export const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
} as const;

export function handleSuperAdminApiError(err: unknown, scope: string): NextResponse {
  const message = err instanceof Error ? err.message : "";
  const isRedirect =
    typeof err === "object" &&
    err !== null &&
    "digest" in err &&
    typeof (err as { digest?: unknown }).digest === "string" &&
    (err as { digest: string }).digest.startsWith("NEXT_REDIRECT");

  const isForbidden =
    message.includes("Super Admin access is required") ||
    message.toLowerCase().includes("forbidden");

  const isUnauthorized =
    isRedirect ||
    message.toLowerCase().includes("authentication required") ||
    message.toLowerCase().includes("log in");

  const explicitStatus =
    typeof err === "object" &&
    err !== null &&
    "statusCode" in err &&
    typeof (err as { statusCode?: unknown }).statusCode === "number"
      ? (err as { statusCode: number }).statusCode
      : typeof err === "object" &&
          err !== null &&
          "status" in err &&
          typeof (err as { status?: unknown }).status === "number"
        ? (err as { status: number }).status
        : 500;

  const status = isForbidden ? 403 : isUnauthorized ? 401 : explicitStatus;

  if (status >= 500) {
    console.error(`[${scope}] Unexpected error:`, err);
  }

  const safeError =
    status === 401
      ? "Authentication required."
      : status === 403
        ? "Forbidden: Super Admin access is required."
        : status >= 400 && status < 500 && message
          ? message
          : "Internal server error.";

  return NextResponse.json(
    { success: false, error: safeError },
    { status, headers: PRIVATE_NO_STORE_HEADERS }
  );
}
