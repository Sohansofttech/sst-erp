function makeForbiddenError(message: string): Error {
  const err = new Error(message);
  err.name = "ForbiddenError";
  return err;
}

/**
 * Returns the authenticated user's ID when operating in the HOSTEL_WARDEN role so
 * hostel queries and mutations stay scoped to blocks assigned to that Warden.
 * Returns undefined for Institution Admin / Admin roles (institution-wide access).
 */
export function getScopedWardenUserId(
  userRole?: string | null,
  userId?: string | null,
): string | undefined {
  const roleUpper = (userRole || "").trim().toUpperCase();
  if (roleUpper !== "HOSTEL_WARDEN") return undefined;
  const trimmed = (userId || "").trim();
  if (!trimmed) {
    throw makeForbiddenError("Forbidden: Authenticated Warden identity is required for hostel access.");
  }
  return trimmed;
}

export function createWardenScopeForbiddenError(
  message = "Forbidden: You can only manage resources in your assigned hostel blocks.",
): Error {
  return makeForbiddenError(message);
}
