import { connection, NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import {
  confirmAdminMfaEnrollment,
  disableAdminMfa,
  getAdminMfaStatus,
  regenerateAdminBackupCodes,
  setupAdminMfa,
} from "@/lib/security/totp-mfa";
import { handleSuperAdminApiError, PRIVATE_NO_STORE_HEADERS } from "@/lib/super-admin/api-response";

const mfaActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("setup") }),
  z.object({
    action: z.literal("enroll"),
    totpCode: z.string().regex(/^\d{6}$/, "Enter the 6-digit authenticator code."),
  }),
  z.object({
    action: z.literal("regenerate_codes"),
    totpCode: z.string().regex(/^\d{6}$/, "Enter your current 6-digit authenticator code."),
  }),
  z.object({
    action: z.literal("disable"),
    totpCode: z.string().optional(),
    backupCode: z.string().optional(),
  }),
]);

export async function GET() {
  await connection();
  try {
    const actor = await requireSuperAdmin();
    if (!actor.id) {
      return NextResponse.json(
        { success: false, error: "Verified Super Admin user ID is required." },
        { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const status = await getAdminMfaStatus(actor.id);
    return NextResponse.json(
      {
        success: true,
        data: {
          ...status,
          email: actor.email,
        },
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    return handleSuperAdminApiError(err, "SecurityMfaGET");
  }
}

export async function POST(req: NextRequest) {
  await connection();
  try {
    const actor = await requireSuperAdmin();
    if (!actor.id || !actor.email) {
      return NextResponse.json(
        { success: false, error: "Verified Super Admin account is required." },
        { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const raw = await req.json().catch(() => null);
    const parsed = mfaActionSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? "Invalid MFA request." },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    if (parsed.data.action === "setup") {
      const mfaData = await setupAdminMfa(actor.id, actor.email);
      const qrCodeDataUrl = await QRCode.toDataURL(mfaData.otpauthUri, {
        width: 220,
        margin: 2,
        color: { dark: "#0F172A", light: "#FFFFFF" },
      });

      return NextResponse.json(
        {
          success: true,
          data: {
            qrCodeDataUrl,
            otpauthUri: mfaData.otpauthUri,
            secretBase32: mfaData.secretBase32,
            backupCodes: mfaData.backupCodes,
          },
        },
        { headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    if (parsed.data.action === "enroll") {
      const confirmed = await confirmAdminMfaEnrollment(actor.id, parsed.data.totpCode);
      if (!confirmed) {
        return NextResponse.json(
          { success: false, error: "Invalid or expired verification code. Enter a current code or restart setup." },
          { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
        );
      }

      const status = await getAdminMfaStatus(actor.id);
      return NextResponse.json(
        {
          success: true,
          message: "Two-factor authentication has been enrolled and enabled.",
          data: status,
        },
        { headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    if (parsed.data.action === "regenerate_codes") {
      const result = await regenerateAdminBackupCodes(actor.id, parsed.data.totpCode, actor.email);
      if (!result.success || !result.backupCodes) {
        return NextResponse.json(
          { success: false, error: result.error ?? "Failed to regenerate backup codes." },
          { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
        );
      }
      const status = await getAdminMfaStatus(actor.id);
      return NextResponse.json(
        {
          success: true,
          message: "New recovery codes generated. Previous unused codes are now invalidated.",
          data: {
            backupCodes: result.backupCodes,
            status,
          },
        },
        { headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const result = await disableAdminMfa(
      actor.id,
      {
        totpCode: parsed.data.totpCode,
        backupCode: parsed.data.backupCode,
      },
      actor.email
    );
    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error ?? "Verification failed. Could not disable 2FA." },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      );
    }

    const status = await getAdminMfaStatus(actor.id);
    return NextResponse.json(
      {
        success: true,
        message: "Two-factor authentication has been disabled. You may re-enroll at any time.",
        data: status,
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    );
  } catch (err) {
    return handleSuperAdminApiError(err, "SecurityMfaPOST");
  }
}
