import { NextRequest, NextResponse } from "next/server";
import { BILLING_SESSION_COOKIE_NAME } from "@/lib/auth/billing-session";
import { getSecureCookieOptions } from "@/lib/auth/cookies";
import { validateMutationOrigin } from "@/lib/security/csrf";

// Ends only the central Subscription Center session; the ERP session cookies are untouched.
export async function POST(req: NextRequest) {
  if (!validateMutationOrigin(req).valid) {
    return NextResponse.json({ success: false, error: "Invalid request origin" }, { status: 403 });
  }
  const response = NextResponse.json(
    { success: true },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
  response.cookies.set({
    name: BILLING_SESSION_COOKIE_NAME,
    value: "",
    ...getSecureCookieOptions(req, { expires: new Date(0) }),
  });
  return response;
}
