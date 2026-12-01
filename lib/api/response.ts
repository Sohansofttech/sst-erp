import { NextResponse } from "next/server";
import { UnauthorizedError, ForbiddenError } from "@/lib/auth/errors";

/**
 * Checks whether an error represents an internal database, driver, or infrastructure fault
 * whose internal details (SQL, tables, columns, connection strings) must never be sent to clients.
 */
export function isInternalDatabaseError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof Error ? err.name : "";
  const code = (err as Record<string, unknown>)?.code;

  return (
    name.includes("PrismaClient") ||
    name === "PrismaClientKnownRequestError" ||
    name === "PrismaClientUnknownRequestError" ||
    name === "PrismaClientRustPanicError" ||
    name === "PrismaClientInitializationError" ||
    name === "PrismaClientValidationError" ||
    (typeof code === "string" && code.startsWith("P")) ||
    msg.includes("Raw query failed") ||
    msg.includes("syntax error at or near") ||
    msg.includes("relation \"") ||
    msg.includes("column \"") ||
    msg.includes("Connection terminated") ||
    msg.includes("terminating connection") ||
    (msg.includes("timeout") && msg.includes("pool")) ||
    msg.includes("ECONNREFUSED") ||
    msg.includes("ENOTFOUND")
  );
}

/**
 * Standardized API Error Response Formatter.
 * - Masks internal database, connection, and query errors with generic message.
 * - Resolves proper HTTP status (401, 403, 400, 404, 409, 500).
 * - Logs details safely on server without leaking stack traces or schemas.
 */
export function apiErrorResponse(
  err: unknown,
  fallbackMessage = "An unexpected error occurred. Please try again later.",
  statusCode?: number
): NextResponse {
  // Let Next.js internal redirects or SSR control errors pass through
  if ((err as Record<string, unknown>)?.digest?.toString().startsWith("NEXT_")) {
    throw err;
  }

  let status = statusCode;
  let clientMessage = fallbackMessage;

  if (err instanceof UnauthorizedError || (err as Error)?.name === "UnauthorizedError") {
    status = status || 401;
    clientMessage = (err as Error).message || "Authentication required.";
  } else if (err instanceof ForbiddenError || (err as Error)?.name === "ForbiddenError") {
    status = status || 403;
    clientMessage = (err as Error).message || "Access denied.";
  } else if ((err as Record<string, unknown>)?.statusCode === 400 || (err as Record<string, unknown>)?.status === 400) {
    status = 400;
    clientMessage = (err as Error).message || fallbackMessage;
  } else if ((err as Record<string, unknown>)?.statusCode === 404 || (err as Record<string, unknown>)?.status === 404) {
    status = 404;
    clientMessage = (err as Error).message || fallbackMessage;
  } else if ((err as Record<string, unknown>)?.statusCode === 409 || (err as Record<string, unknown>)?.status === 409) {
    status = 409;
    clientMessage = (err as Error).message || fallbackMessage;
  } else {
    // Check if error is internal database or server failure
    const isDbError = isInternalDatabaseError(err);
    if (isDbError) {
      status = status || 500;
      clientMessage = fallbackMessage;
      console.error("[InternalDatabaseError] Masked database error:", err);
    } else {
      status = status || ((err as Record<string, unknown>)?.statusCode as number) || ((err as Record<string, unknown>)?.status as number) || 500;
      if (status >= 500) {
        clientMessage = fallbackMessage;
        console.error("[ServerError] Internal server error:", err);
      } else {
        clientMessage = (err as Error)?.message || fallbackMessage;
      }
    }
  }

  return NextResponse.json(
    {
      success: false,
      error: clientMessage,
    },
    { status }
  );
}

export function apiSuccessResponse<T>(data: T, message?: string, init?: ResponseInit): NextResponse {
  return NextResponse.json(
    {
      success: true,
      ...(message ? { message } : {}),
      data,
    },
    init
  );
}
