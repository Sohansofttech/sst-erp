import { NextRequest, NextResponse } from "next/server";
import {
  handleAdminApiError,
  requireActiveSubscription,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireWriteReq } from "@/lib/security/support-access";
import { verifyOfflineFeePayment } from "@/lib/services/institution-admin.service";

function readText(value: unknown, maxLength = 200) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

/**
 * Authorised verification of a previously recorded PENDING offline payment
 * (UPI / card POS / cheque / bank transfer).
 *
 * Only an authenticated institution user with fees:write may promote a payment
 * to SUCCESS. This is the single place where offline non-cash payments become
 * settled; it re-checks tenant ownership, balances and duplicate references and
 * issues exactly one receipt.
 */
export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId, actorDisplayName } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.FEES_WRITE,
    });
    await requireWriteReq(req, institutionId);

    const body = await req.json();
    const paymentId = readText(body.paymentId, 64);
    const verificationReference = readText(body.verificationReference, 200);
    const remarks = readText(body.remarks, 500);
    const verifiedAtRaw = readText(body.verifiedAt, 40);

    if (!paymentId) {
      return NextResponse.json(
        { success: false, error: "Payment ID is required." },
        { status: 400 },
      );
    }
    if (!verificationReference) {
      return NextResponse.json(
        {
          success: false,
          error: "A verification reference (bank / UPI / POS reference) is required.",
        },
        { status: 400 },
      );
    }

    let verifiedAt: Date | undefined;
    if (verifiedAtRaw) {
      const parsed = new Date(verifiedAtRaw);
      if (Number.isNaN(parsed.getTime())) {
        return NextResponse.json(
          { success: false, error: "Invalid verification date." },
          { status: 400 },
        );
      }
      verifiedAt = parsed;
    }

    const result = await verifyOfflineFeePayment(institutionId, {
      paymentId,
      actorUserId: userId,
      actorDisplayName: actorDisplayName ?? undefined,
      verificationReference,
      remarks: remarks || undefined,
      verifiedAt,
    });

    return NextResponse.json({
      success: true,
      message: result.alreadyProcessed
        ? "Payment was already verified. Existing receipt returned."
        : "Payment verified, invoice balance updated and receipt generated.",
      data: result,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
