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
  getFixedAssets,
  createFixedAsset,
  getAssetMaintenanceLogs,
  recordAssetMaintenance,
  updateAssetMaintenanceStatus,
} from "@/lib/services/inventory.service";

function handleAssetError(error: any) {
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
  const message = error?.message || "Asset request failed.";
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
    await requireSchoolInstitution(institutionId, "Fixed Assets");
    await requireReadReq(req, institutionId);

    const status = req.nextUrl.searchParams.get("status") || undefined;
    const search = req.nextUrl.searchParams.get("search") || undefined;
    const divisionId = req.nextUrl.searchParams.get("divisionId") || undefined;

    const [assets, maintenanceLogs] = await Promise.all([
      getFixedAssets(institutionId, { status, search, divisionId }),
      getAssetMaintenanceLogs(institutionId),
    ]);

    return NextResponse.json({
      success: true,
      data: { assets, maintenanceLogs },
    });
  } catch (error) {
    return handleAssetError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.INVENTORY_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Fixed Assets");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body.type === "LOG_MAINTENANCE") {
      const log = await recordAssetMaintenance(institutionId, body, userId);
      return NextResponse.json({
        success: true,
        message: "Asset maintenance log recorded.",
        data: log,
      });
    }

    const asset = await createFixedAsset(institutionId, body, userId);
    return NextResponse.json({
      success: true,
      message: `Fixed asset '${asset.name}' (${asset.assetTag}) registered.`,
      data: asset,
    });
  } catch (error) {
    return handleAssetError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.INVENTORY_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Fixed Assets");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body.type === "UPDATE_MAINTENANCE_STATUS") {
      if (!body.id || !["SCHEDULED", "IN_PROGRESS", "COMPLETED"].includes(String(body.status || "").toUpperCase())) {
        return NextResponse.json(
          { success: false, error: "Maintenance ID and valid status required." },
          { status: 400 }
        );
      }
      const updated = await updateAssetMaintenanceStatus(
        institutionId,
        body.id,
        String(body.status).toUpperCase() as "SCHEDULED" | "IN_PROGRESS" | "COMPLETED",
        userId
      );
      return NextResponse.json({
        success: true,
        message: `Maintenance status updated to ${updated.status}.`,
        data: updated,
      });
    }

    return NextResponse.json({ success: false, error: "Unsupported asset action." }, { status: 400 });
  } catch (error) {
    return handleAssetError(error);
  }
}

export const PATCH = PUT;
