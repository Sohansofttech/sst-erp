import { NextRequest, NextResponse } from "next/server";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireSchoolInstitution } from "@/lib/security/school-gate";
import {
  getPurchaseRequests,
  createPurchaseRequest,
  reviewPurchaseRequest,
  getPurchaseOrders,
  createPurchaseOrder,
  receiveGoodsNote,
} from "@/lib/services/inventory.service";

function handleProcurementError(error: any) {
  if (
    error?.digest?.startsWith("NEXT_") ||
    error?.statusCode ||
    error?.status ||
    error?.name === "UnauthorizedError" ||
    error?.name === "ForbiddenError" ||
    error?.name === "SubscriptionExpiredError" ||
    error?.code === "SUBSCRIPTION_EXPIRED"
  ) {
    return handleAdminApiError(error);
  }
  const message = error?.message || "Procurement request failed.";
  return NextResponse.json(
    { success: false, error: message },
    { status: /not found/i.test(message) ? 404 : 400 }
  );
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.INVENTORY_READ,
    });
    await requireSchoolInstitution(institutionId, "Inventory Procurement");
    await requireReadReq(req, institutionId);

    const status = req.nextUrl.searchParams.get("status") || undefined;
    const divisionId = req.nextUrl.searchParams.get("divisionId") || undefined;
    const [requests, orders] = await Promise.all([
      getPurchaseRequests(institutionId, status, divisionId),
      getPurchaseOrders(institutionId, status, divisionId),
    ]);

    return NextResponse.json({
      success: true,
      data: { requests, orders },
    });
  } catch (error) {
    return handleProcurementError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.INVENTORY_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Inventory Procurement");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body.type === "CREATE_PO") {
      const po = await createPurchaseOrder(institutionId, body, userId);
      return NextResponse.json({
        success: true,
        message: `Purchase Order ${po.poNumber} created.`,
        data: po,
      });
    }

    if (body.type === "RECEIVE_GRN") {
      const grn = await receiveGoodsNote(institutionId, body, userId);
      return NextResponse.json({
        success: true,
        message: `Goods Receipt Note ${grn.grnNumber} recorded and stock updated.`,
        data: grn,
      });
    }

    // Default: Create Purchase Request
    const pr = await createPurchaseRequest(institutionId, body, userId);
    return NextResponse.json({
      success: true,
      message: `Purchase Request ${pr.requestNumber} submitted.`,
      data: pr,
    });
  } catch (error) {
    return handleProcurementError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.INVENTORY_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Inventory Procurement");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body.type === "REVIEW_PR") {
      if (!body.id || !["APPROVED", "REJECTED"].includes(String(body.decision || "").toUpperCase())) {
        return NextResponse.json(
          { success: false, error: "PR ID and decision (APPROVED/REJECTED) required." },
          { status: 400 }
        );
      }
      const updated = await reviewPurchaseRequest(
        institutionId,
        body.id,
        String(body.decision).toUpperCase() as "APPROVED" | "REJECTED",
        userId
      );
      return NextResponse.json({
        success: true,
        message: `Purchase request ${updated.status.toLowerCase()}.`,
        data: updated,
      });
    }

    return NextResponse.json({ success: false, error: "Unsupported procurement action." }, { status: 400 });
  } catch (error) {
    return handleProcurementError(error);
  }
}

export const PATCH = PUT;
