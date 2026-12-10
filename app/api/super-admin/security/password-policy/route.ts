import { connection, NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import {
  getSecurityPasswordPolicy,
  passwordPolicyInputSchema,
  updateSecurityPasswordPolicy,
} from "@/lib/security/password-policy";
import { handleSuperAdminApiError, PRIVATE_NO_STORE_HEADERS } from "@/lib/super-admin/api-response";

export async function GET() {
  await connection();
  try {
    await requireSuperAdmin();
    const policy = await getSecurityPasswordPolicy();
    return NextResponse.json(
      { success: true, data: policy },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    return handleSuperAdminApiError(err, "SecurityPasswordPolicyGET");
  }
}

export async function PUT(req: NextRequest) {
  await connection();
  try {
    const actor = await requireSuperAdmin();
    const raw = await req.json().catch(() => null);
    const parsed = passwordPolicyInputSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message ?? "Invalid password policy values.",
        },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const updated = await updateSecurityPasswordPolicy(parsed.data, {
      id: actor.id,
      email: actor.email,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Password and lockout policy updated across platform authentication.",
        data: updated,
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    return handleSuperAdminApiError(err, "SecurityPasswordPolicyPUT");
  }
}
