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
  getInventoryOverview,
  getInventoryCategories,
  createInventoryCategory,
  getInventorySuppliers,
  createInventorySupplier,
  updateInventorySupplier,
  getInventoryItems,
  createInventoryItem,
  updateInventoryItem,
  recordStockMovement,
  getStockMovements,
  type StockMovementType,
} from "@/lib/services/inventory.service";

function handleInventoryError(error: any) {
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
  const message = error?.message || "Inventory request failed.";
  const isNotFound = /not found/i.test(message);
  return NextResponse.json(
    { success: false, error: message },
    { status: isNotFound ? 404 : 400 }
  );
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.INVENTORY_READ,
    });
    await requireSchoolInstitution(institutionId, "Inventory & Assets");
    await requireReadReq(req, institutionId);

    const view = req.nextUrl.searchParams.get("view") || "overview";
    const divisionId = req.nextUrl.searchParams.get("divisionId") || undefined;

    if (view === "categories") {
      const categories = await getInventoryCategories(institutionId);
      return NextResponse.json({ success: true, data: categories });
    }

    if (view === "suppliers") {
      const suppliers = await getInventorySuppliers(institutionId);
      return NextResponse.json({ success: true, data: suppliers });
    }

    if (view === "movements" || view === "ledger") {
      const itemId = req.nextUrl.searchParams.get("itemId") || undefined;
      const movementType = req.nextUrl.searchParams.get("movementType") || undefined;
      const movements = await getStockMovements(institutionId, { itemId, movementType });
      return NextResponse.json({ success: true, data: movements });
    }

    if (view === "items") {
      const search = req.nextUrl.searchParams.get("search") || undefined;
      const categoryId = req.nextUrl.searchParams.get("categoryId") || undefined;
      const lowStockOnly = req.nextUrl.searchParams.get("lowStockOnly") === "true";
      const items = await getInventoryItems(institutionId, {
        search,
        categoryId,
        lowStockOnly,
        divisionId,
      });
      return NextResponse.json({ success: true, data: items });
    }

    // Default: overview + categories + suppliers + items + recent movements
    const [overview, categories, suppliers, items, movements] = await Promise.all([
      getInventoryOverview(institutionId, divisionId),
      getInventoryCategories(institutionId),
      getInventorySuppliers(institutionId),
      getInventoryItems(institutionId, { divisionId }),
      getStockMovements(institutionId),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        overview,
        categories,
        suppliers,
        items,
        movements,
      },
    });
  } catch (error) {
    return handleInventoryError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.INVENTORY_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Inventory & Assets");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body.type === "CREATE_CATEGORY") {
      const category = await createInventoryCategory(institutionId, body, userId);
      return NextResponse.json({
        success: true,
        message: `Category '${category.name}' created.`,
        data: category,
      });
    }

    if (body.type === "CREATE_SUPPLIER") {
      const supplier = await createInventorySupplier(institutionId, body, userId);
      return NextResponse.json({
        success: true,
        message: `Supplier '${supplier.name}' added.`,
        data: supplier,
      });
    }

    if (body.type === "STOCK_MOVEMENT") {
      const movementType = String(body.movementType || "").toUpperCase() as StockMovementType;
      if (!["INWARD", "ISSUE", "RETURN", "ADJUSTMENT", "TRANSFER"].includes(movementType)) {
        return NextResponse.json(
          { success: false, error: "Invalid stock movement type." },
          { status: 400 }
        );
      }
      const movement = await recordStockMovement(
        institutionId,
        {
          itemId: body.itemId,
          movementType,
          quantity: Number(body.quantity),
          unitCost: body.unitCost !== undefined && body.unitCost !== "" ? Number(body.unitCost) : undefined,
          fromLocation: body.fromLocation,
          toLocation: body.toLocation,
          issuedToName: body.issuedToName,
          issuedToDepartment: body.issuedToDepartment,
          referenceNumber: body.referenceNumber,
          notes: body.notes,
        },
        userId
      );
      return NextResponse.json({
        success: true,
        message: `Stock ${movementType.toLowerCase()} recorded (Balance: ${movement.balanceAfter}).`,
        data: movement,
      });
    }

    // Default: Create Inventory Item
    const item = await createInventoryItem(institutionId, body, userId);
    return NextResponse.json({
      success: true,
      message: `Item '${item.name}' (${item.sku}) added to inventory.`,
      data: item,
    });
  } catch (error) {
    return handleInventoryError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.INVENTORY_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Inventory & Assets");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (body.type === "UPDATE_SUPPLIER") {
      if (!body.id) {
        return NextResponse.json({ success: false, error: "Supplier ID required." }, { status: 400 });
      }
      const supplier = await updateInventorySupplier(institutionId, body.id, body, userId);
      return NextResponse.json({ success: true, message: "Supplier updated.", data: supplier });
    }

    if (!body.id) {
      return NextResponse.json({ success: false, error: "Item ID is required." }, { status: 400 });
    }
    const updated = await updateInventoryItem(institutionId, body.id, body, userId);
    return NextResponse.json({ success: true, message: "Inventory item updated.", data: updated });
  } catch (error) {
    return handleInventoryError(error);
  }
}

export const PATCH = PUT;
