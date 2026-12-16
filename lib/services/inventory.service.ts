import crypto from "crypto";
import { db } from "../db";

export type StockMovementType = "INWARD" | "ISSUE" | "RETURN" | "ADJUSTMENT" | "TRANSFER";

function toNum(v: unknown, fallback = 0): number {
  if (v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

async function writeInventoryAudit(
  institutionId: string,
  actorUserId: string | undefined,
  action: string,
  entityType: string,
  entityId: string,
  payload: Record<string, unknown>
) {
  try {
    if (typeof (db as any).$executeRawUnsafe !== "function") return;
    await (db as any).$executeRawUnsafe(
      `INSERT INTO audit_logs ("id", "institutionId", "actorUserId", "action", "entityType", "entityId", "newValuesJson", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      crypto.randomUUID(),
      institutionId,
      actorUserId || null,
      action,
      entityType,
      entityId,
      JSON.stringify(payload)
    );
  } catch {
    // Non-blocking audit log fallback
  }
}

function genDocNumber(prefix: string): string {
  const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `${prefix}-${datePart}-${rand}`;
}

export function computeStockDelta(
  currentStock: number,
  movementType: StockMovementType,
  rawQuantity: number
): { nextStock: number; signedDelta: number } {
  const qty = Math.abs(toNum(rawQuantity, 0));
  if (movementType === "TRANSFER") {
    if (qty <= 0) throw new Error("Transfer quantity must be greater than zero.");
    if (qty > currentStock) {
      throw new Error(`Insufficient stock (${currentStock}) to transfer ${qty}.`);
    }
    return { nextStock: round2(currentStock), signedDelta: 0 };
  }

  if (movementType === "INWARD" || movementType === "RETURN") {
    if (qty <= 0) throw new Error("Quantity must be greater than zero.");
    return { nextStock: round2(currentStock + qty), signedDelta: round2(qty) };
  }

  if (movementType === "ISSUE") {
    if (qty <= 0) throw new Error("Issue quantity must be greater than zero.");
    if (currentStock < qty) {
      throw new Error(`Insufficient stock (${currentStock} available, requested ${qty}).`);
    }
    return { nextStock: round2(currentStock - qty), signedDelta: round2(-qty) };
  }

  // ADJUSTMENT accepts positive or negative delta
  const delta = toNum(rawQuantity, 0);
  if (delta === 0) throw new Error("Adjustment quantity cannot be zero.");
  const next = round2(currentStock + delta);
  if (next < 0) {
    throw new Error(`Adjustment would result in negative stock (${next}).`);
  }
  return { nextStock: next, signedDelta: round2(delta) };
}

export async function getInventoryCategories(institutionId: string) {
  return db.inventoryCategory.findMany({
    where: { institutionId, isActive: true },
    orderBy: { name: "asc" },
  });
}

export async function createInventoryCategory(
  institutionId: string,
  data: { name: string; code?: string; description?: string },
  actorUserId?: string
) {
  if (!data.name?.trim()) throw new Error("Category name is required.");
  const code = (data.code?.trim() || data.name.trim().replace(/[^A-Za-z0-9]+/g, "_"))
    .toUpperCase()
    .slice(0, 32);

  const dup = await db.inventoryCategory.findFirst({
    where: { institutionId, code },
  });
  if (dup) throw new Error(`Category code '${code}' already exists.`);

  const created = await db.inventoryCategory.create({
    data: {
      institutionId,
      name: data.name.trim(),
      code,
      description: data.description?.trim() || null,
    },
  });
  await writeInventoryAudit(institutionId, actorUserId, "INVENTORY_CATEGORY_CREATED", "INVENTORY_CATEGORY", created.id, {
    name: created.name,
    code: created.code,
  });
  return created;
}

export async function getInventorySuppliers(institutionId: string) {
  return db.inventorySupplier.findMany({
    where: { institutionId, isActive: true },
    orderBy: { name: "asc" },
  });
}

export async function createInventorySupplier(
  institutionId: string,
  data: {
    name: string;
    code?: string;
    contactPerson?: string;
    phone?: string;
    email?: string;
    gstNumber?: string;
    address?: string;
  },
  actorUserId?: string
) {
  if (!data.name?.trim()) throw new Error("Supplier name is required.");
  const existing = await db.inventorySupplier.findFirst({
    where: { institutionId, name: { equals: data.name.trim(), mode: "insensitive" } },
  });
  if (existing) throw new Error(`Supplier '${data.name.trim()}' already exists.`);

  const created = await db.inventorySupplier.create({
    data: {
      institutionId,
      name: data.name.trim(),
      code: data.code?.trim() || null,
      contactPerson: data.contactPerson?.trim() || null,
      phone: data.phone?.trim() || null,
      email: data.email?.trim() || null,
      gstNumber: data.gstNumber?.trim() || null,
      address: data.address?.trim() || null,
    },
  });
  await writeInventoryAudit(institutionId, actorUserId, "INVENTORY_SUPPLIER_CREATED", "INVENTORY_SUPPLIER", created.id, {
    name: created.name,
  });
  return created;
}

export async function updateInventorySupplier(
  institutionId: string,
  id: string,
  data: Partial<{
    name: string;
    code: string;
    contactPerson: string;
    phone: string;
    email: string;
    gstNumber: string;
    address: string;
    isActive: boolean;
  }>,
  actorUserId?: string
) {
  const existing = await db.inventorySupplier.findFirst({
    where: { id, institutionId },
  });
  if (!existing) throw new Error("Supplier not found or access denied.");

  const updated = await db.inventorySupplier.update({
    where: { id },
    data: {
      ...(data.name ? { name: data.name.trim() } : {}),
      ...(data.code !== undefined ? { code: data.code?.trim() || null } : {}),
      ...(data.contactPerson !== undefined ? { contactPerson: data.contactPerson?.trim() || null } : {}),
      ...(data.phone !== undefined ? { phone: data.phone?.trim() || null } : {}),
      ...(data.email !== undefined ? { email: data.email?.trim() || null } : {}),
      ...(data.gstNumber !== undefined ? { gstNumber: data.gstNumber?.trim() || null } : {}),
      ...(data.address !== undefined ? { address: data.address?.trim() || null } : {}),
      ...(data.isActive !== undefined ? { isActive: Boolean(data.isActive) } : {}),
    },
  });
  await writeInventoryAudit(institutionId, actorUserId, "INVENTORY_SUPPLIER_UPDATED", "INVENTORY_SUPPLIER", id, {
    name: updated.name,
  });
  return updated;
}

export async function getInventoryItems(
  institutionId: string,
  filters?: { search?: string; categoryId?: string; lowStockOnly?: boolean; divisionId?: string }
) {
  const where: any = {
    institutionId,
    isActive: true,
    ...(filters?.categoryId && filters.categoryId !== "ALL" ? { categoryId: filters.categoryId } : {}),
    ...(filters?.divisionId ? { divisionId: filters.divisionId } : {}),
  };

  if (filters?.search?.trim()) {
    const q = filters.search.trim();
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { sku: { contains: q, mode: "insensitive" } },
      { location: { contains: q, mode: "insensitive" } },
    ];
  }

  const rows = await db.inventoryItem.findMany({
    where,
    include: {
      category: { select: { id: true, name: true, code: true } },
      preferredSupplier: { select: { id: true, name: true } },
    },
    orderBy: { name: "asc" },
    take: 300,
  });

  const mapped = rows.map((r) => {
    const currentStock = toNum(r.currentStock);
    const minStockLevel = toNum(r.minStockLevel);
    return {
      ...r,
      currentStock,
      minStockLevel,
      reorderQuantity: toNum(r.reorderQuantity),
      unitCost: toNum(r.unitCost),
      stockValue: round2(currentStock * toNum(r.unitCost)),
      isLowStock: currentStock <= minStockLevel,
    };
  });

  return filters?.lowStockOnly ? mapped.filter((m) => m.isLowStock) : mapped;
}

export async function createInventoryItem(
  institutionId: string,
  data: {
    sku?: string;
    name: string;
    unit?: string;
    categoryId?: string | null;
    preferredSupplierId?: string | null;
    divisionId?: string | null;
    currentStock?: number;
    minStockLevel?: number;
    reorderQuantity?: number;
    unitCost?: number;
    location?: string;
    description?: string;
  },
  actorUserId?: string
) {
  if (!data.name?.trim()) throw new Error("Item name is required.");
  const sku = (data.sku?.trim() || genDocNumber("SKU")).toUpperCase();

  const dup = await db.inventoryItem.findFirst({ where: { institutionId, sku } });
  if (dup) throw new Error(`SKU '${sku}' already exists in inventory.`);

  if (data.categoryId) {
    const cat = await db.inventoryCategory.findFirst({
      where: { id: data.categoryId, institutionId },
    });
    if (!cat) throw new Error("Category not found in this institution.");
  }
  if (data.preferredSupplierId) {
    const sup = await db.inventorySupplier.findFirst({
      where: { id: data.preferredSupplierId, institutionId },
    });
    if (!sup) throw new Error("Supplier not found in this institution.");
  }

  const initialStock = Math.max(0, toNum(data.currentStock, 0));
  const unitCost = Math.max(0, toNum(data.unitCost, 0));

  const created = await db.$transaction(async (tx: any) => {
    const item = await tx.inventoryItem.create({
      data: {
        institutionId,
        divisionId: data.divisionId || null,
        categoryId: data.categoryId || null,
        preferredSupplierId: data.preferredSupplierId || null,
        sku,
        name: data.name.trim(),
        unit: data.unit?.trim().toUpperCase() || "PCS",
        currentStock: initialStock,
        minStockLevel: Math.max(0, toNum(data.minStockLevel, 5)),
        reorderQuantity: Math.max(0, toNum(data.reorderQuantity, 10)),
        unitCost,
        location: data.location?.trim() || "Central Store",
        description: data.description?.trim() || null,
      },
      include: {
        category: { select: { id: true, name: true, code: true } },
        preferredSupplier: { select: { id: true, name: true } },
      },
    });

    if (initialStock > 0) {
      await tx.inventoryStockMovement.create({
        data: {
          institutionId,
          itemId: item.id,
          movementType: "INWARD",
          quantity: initialStock,
          balanceAfter: initialStock,
          unitCost,
          toLocation: item.location,
          referenceNumber: "OPENING-BALANCE",
          notes: "Initial opening stock",
          recordedByUserId: actorUserId || null,
        },
      });
    }

    return item;
  });

  await writeInventoryAudit(institutionId, actorUserId, "INVENTORY_ITEM_CREATED", "INVENTORY_ITEM", created.id, {
    sku: created.sku,
    name: created.name,
    initialStock,
  });

  return {
    ...created,
    currentStock: toNum(created.currentStock),
    minStockLevel: toNum(created.minStockLevel),
    reorderQuantity: toNum(created.reorderQuantity),
    unitCost: toNum(created.unitCost),
    isLowStock: toNum(created.currentStock) <= toNum(created.minStockLevel),
  };
}

export async function updateInventoryItem(
  institutionId: string,
  id: string,
  data: Partial<{
    name: string;
    unit: string;
    categoryId: string | null;
    preferredSupplierId: string | null;
    minStockLevel: number;
    reorderQuantity: number;
    unitCost: number;
    location: string;
    description: string;
    isActive: boolean;
  }>,
  actorUserId?: string
) {
  const existing = await db.inventoryItem.findFirst({ where: { id, institutionId } });
  if (!existing) throw new Error("Inventory item not found or access denied.");

  if (data.categoryId) {
    const cat = await db.inventoryCategory.findFirst({
      where: { id: data.categoryId, institutionId },
    });
    if (!cat) throw new Error("Category not found in this institution.");
  }
  if (data.preferredSupplierId) {
    const sup = await db.inventorySupplier.findFirst({
      where: { id: data.preferredSupplierId, institutionId },
    });
    if (!sup) throw new Error("Supplier not found in this institution.");
  }

  const updated = await db.inventoryItem.update({
    where: { id },
    data: {
      ...(data.name ? { name: data.name.trim() } : {}),
      ...(data.unit ? { unit: data.unit.trim().toUpperCase() } : {}),
      ...(data.categoryId !== undefined ? { categoryId: data.categoryId || null } : {}),
      ...(data.preferredSupplierId !== undefined ? { preferredSupplierId: data.preferredSupplierId || null } : {}),
      ...(data.minStockLevel !== undefined ? { minStockLevel: Math.max(0, toNum(data.minStockLevel)) } : {}),
      ...(data.reorderQuantity !== undefined ? { reorderQuantity: Math.max(0, toNum(data.reorderQuantity)) } : {}),
      ...(data.unitCost !== undefined ? { unitCost: Math.max(0, toNum(data.unitCost)) } : {}),
      ...(data.location !== undefined ? { location: data.location?.trim() || null } : {}),
      ...(data.description !== undefined ? { description: data.description?.trim() || null } : {}),
      ...(data.isActive !== undefined ? { isActive: Boolean(data.isActive) } : {}),
    },
    include: {
      category: { select: { id: true, name: true, code: true } },
      preferredSupplier: { select: { id: true, name: true } },
    },
  });

  await writeInventoryAudit(institutionId, actorUserId, "INVENTORY_ITEM_UPDATED", "INVENTORY_ITEM", id, {
    name: updated.name,
  });
  return {
    ...updated,
    currentStock: toNum(updated.currentStock),
    minStockLevel: toNum(updated.minStockLevel),
    reorderQuantity: toNum(updated.reorderQuantity),
    unitCost: toNum(updated.unitCost),
    isLowStock: toNum(updated.currentStock) <= toNum(updated.minStockLevel),
  };
}

export async function recordStockMovement(
  institutionId: string,
  data: {
    itemId: string;
    movementType: StockMovementType;
    quantity: number;
    unitCost?: number;
    fromLocation?: string;
    toLocation?: string;
    issuedToName?: string;
    issuedToDepartment?: string;
    referenceNumber?: string;
    purchaseOrderId?: string;
    notes?: string;
  },
  actorUserId?: string
) {
  if (!data.itemId || !data.movementType) {
    throw new Error("Item ID and movement type are required.");
  }

  const movement = await db.$transaction(async (tx: any) => {
    if (typeof tx.$queryRaw === "function") {
      await tx.$queryRaw`
        SELECT id FROM inventory_items
        WHERE id::text = ${data.itemId} AND "institutionId" = ${institutionId}
        FOR UPDATE
      `;
    }

    const item = await tx.inventoryItem.findFirst({
      where: { id: data.itemId, institutionId, isActive: true },
    });
    if (!item) throw new Error("Inventory item not found or access denied.");

    const currentStock = toNum(item.currentStock);
    const { nextStock } = computeStockDelta(currentStock, data.movementType, data.quantity);

    const nextLocation =
      data.movementType === "TRANSFER" && data.toLocation?.trim()
        ? data.toLocation.trim()
        : item.location;

    await tx.inventoryItem.update({
      where: { id: item.id },
      data: {
        currentStock: nextStock,
        ...(data.unitCost !== undefined && data.unitCost >= 0 ? { unitCost: toNum(data.unitCost) } : {}),
        ...(nextLocation !== item.location ? { location: nextLocation } : {}),
      },
    });

    return tx.inventoryStockMovement.create({
      data: {
        institutionId,
        itemId: item.id,
        movementType: data.movementType,
        quantity: toNum(data.quantity),
        balanceAfter: nextStock,
        unitCost: data.unitCost !== undefined ? toNum(data.unitCost) : item.unitCost,
        fromLocation: data.fromLocation?.trim() || item.location || null,
        toLocation: data.toLocation?.trim() || null,
        issuedToName: data.issuedToName?.trim() || null,
        issuedToDepartment: data.issuedToDepartment?.trim() || null,
        referenceNumber: data.referenceNumber?.trim() || null,
        purchaseOrderId: data.purchaseOrderId || null,
        notes: data.notes?.trim() || null,
        recordedByUserId: actorUserId || null,
      },
      include: { item: { select: { id: true, sku: true, name: true, unit: true } } },
    });
  });

  await writeInventoryAudit(
    institutionId,
    actorUserId,
    `INVENTORY_STOCK_${data.movementType}`,
    "INVENTORY_ITEM",
    data.itemId,
    { quantity: data.quantity, balanceAfter: toNum(movement.balanceAfter) }
  );

  return {
    ...movement,
    quantity: toNum(movement.quantity),
    balanceAfter: toNum(movement.balanceAfter),
    unitCost: movement.unitCost !== null ? toNum(movement.unitCost) : null,
  };
}

export async function getStockMovements(
  institutionId: string,
  filters?: { itemId?: string; movementType?: string }
) {
  const rows = await db.inventoryStockMovement.findMany({
    where: {
      institutionId,
      ...(filters?.itemId ? { itemId: filters.itemId } : {}),
      ...(filters?.movementType && filters.movementType !== "ALL"
        ? { movementType: filters.movementType }
        : {}),
    },
    include: { item: { select: { id: true, sku: true, name: true, unit: true } } },
    orderBy: { createdAt: "desc" },
    take: 250,
  });

  return rows.map((r) => ({
    ...r,
    quantity: toNum(r.quantity),
    balanceAfter: toNum(r.balanceAfter),
    unitCost: r.unitCost !== null ? toNum(r.unitCost) : null,
  }));
}

export async function getPurchaseRequests(institutionId: string, status?: string, divisionId?: string) {
  const rows = await db.purchaseRequest.findMany({
    where: {
      institutionId,
      ...(status && status !== "ALL" ? { status } : {}),
      ...(divisionId ? { OR: [{ divisionId }, { divisionId: null }] } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return rows.map((r) => {
    let items: any[] = [];
    try {
      items = JSON.parse(r.itemsJson || "[]");
    } catch {}
    return {
      ...r,
      estimatedTotal: toNum(r.estimatedTotal),
      items,
    };
  });
}

export async function createPurchaseRequest(
  institutionId: string,
  data: {
    title: string;
    department?: string;
    requestedByName: string;
    neededByDate?: string;
    divisionId?: string | null;
    items: Array<{ itemId?: string; itemName: string; quantity: number; estimatedUnitCost?: number }>;
    notes?: string;
  },
  actorUserId?: string
) {
  if (!data.title?.trim() || !Array.isArray(data.items) || data.items.length === 0) {
    throw new Error("Purchase request title and at least one item are required.");
  }

  const normalizedItems = data.items.map((it) => ({
    itemId: it.itemId || null,
    itemName: String(it.itemName || "").trim(),
    quantity: Math.max(0.01, toNum(it.quantity, 1)),
    estimatedUnitCost: Math.max(0, toNum(it.estimatedUnitCost, 0)),
  }));
  const estimatedTotal = round2(
    normalizedItems.reduce((sum, it) => sum + it.quantity * it.estimatedUnitCost, 0)
  );

  const created = await db.purchaseRequest.create({
    data: {
      institutionId,
      divisionId: data.divisionId || null,
      requestNumber: genDocNumber("PR"),
      title: data.title.trim(),
      department: data.department?.trim() || null,
      requestedByUserId: actorUserId || null,
      requestedByName: data.requestedByName?.trim() || "Staff",
      neededByDate: data.neededByDate ? new Date(data.neededByDate) : null,
      status: "PENDING",
      itemsJson: JSON.stringify(normalizedItems),
      estimatedTotal,
      notes: data.notes?.trim() || null,
    },
  });

  await writeInventoryAudit(institutionId, actorUserId, "PURCHASE_REQUEST_CREATED", "PURCHASE_REQUEST", created.id, {
    requestNumber: created.requestNumber,
    estimatedTotal,
  });

  return { ...created, estimatedTotal, items: normalizedItems };
}

export async function reviewPurchaseRequest(
  institutionId: string,
  id: string,
  decision: "APPROVED" | "REJECTED",
  actorUserId?: string
) {
  const existing = await db.purchaseRequest.findFirst({ where: { id, institutionId } });
  if (!existing) throw new Error("Purchase request not found.");
  if (existing.status !== "PENDING") {
    throw new Error(`Purchase request is already ${existing.status}.`);
  }

  const updated = await db.purchaseRequest.update({
    where: { id },
    data: {
      status: decision,
      reviewedByUserId: actorUserId || null,
      reviewedAt: new Date(),
    },
  });

  await writeInventoryAudit(institutionId, actorUserId, `PURCHASE_REQUEST_${decision}`, "PURCHASE_REQUEST", id, {
    requestNumber: updated.requestNumber,
  });
  return updated;
}

export async function getPurchaseOrders(institutionId: string, status?: string, divisionId?: string) {
  const rows = await db.purchaseOrder.findMany({
    where: {
      institutionId,
      ...(status && status !== "ALL" ? { status } : {}),
      ...(divisionId ? { OR: [{ divisionId }, { divisionId: null }] } : {}),
    },
    include: {
      supplier: { select: { id: true, name: true, phone: true, email: true } },
      items: {
        include: { item: { select: { id: true, sku: true, name: true, unit: true } } },
      },
      grns: { orderBy: { receivedDate: "desc" } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  return rows.map((po) => ({
    ...po,
    totalAmount: toNum(po.totalAmount),
    items: po.items.map((it) => ({
      ...it,
      quantityOrdered: toNum(it.quantityOrdered),
      quantityReceived: toNum(it.quantityReceived),
      unitCost: toNum(it.unitCost),
      lineTotal: toNum(it.lineTotal),
    })),
  }));
}

export async function createPurchaseOrder(
  institutionId: string,
  data: {
    supplierId: string;
    purchaseRequestId?: string;
    expectedDate?: string;
    divisionId?: string | null;
    items: Array<{ itemId?: string; itemName: string; quantityOrdered: number; unitCost: number }>;
    notes?: string;
  },
  actorUserId?: string
) {
  if (!data.supplierId || !Array.isArray(data.items) || data.items.length === 0) {
    throw new Error("Supplier and at least one order line item are required.");
  }

  const created = await db.$transaction(async (tx: any) => {
    const supplier = await tx.inventorySupplier.findFirst({
      where: { id: data.supplierId, institutionId },
    });
    if (!supplier) throw new Error("Supplier not found in this institution.");

    if (data.purchaseRequestId) {
      const pr = await tx.purchaseRequest.findFirst({
        where: { id: data.purchaseRequestId, institutionId },
      });
      if (!pr) throw new Error("Purchase request not found.");
      if (pr.status === "REJECTED") throw new Error("Cannot convert a rejected purchase request.");
      await tx.purchaseRequest.update({
        where: { id: pr.id },
        data: { status: "CONVERTED_TO_PO" },
      });
    }

    for (const it of data.items) {
      if (it.itemId) {
        const ownedItem = await tx.inventoryItem.findFirst({
          where: { id: it.itemId, institutionId },
          select: { id: true },
        });
        if (!ownedItem) throw new Error("Inventory item not found in this institution.");
      }
    }

    const lineItems = data.items.map((it) => {
      const qty = Math.max(0.01, toNum(it.quantityOrdered, 1));
      const cost = Math.max(0, toNum(it.unitCost, 0));
      return {
        institutionId,
        itemId: it.itemId || null,
        itemName: String(it.itemName || "").trim(),
        quantityOrdered: qty,
        quantityReceived: 0,
        unitCost: cost,
        lineTotal: round2(qty * cost),
      };
    });

    const totalAmount = round2(lineItems.reduce((s, it) => s + it.lineTotal, 0));

    return tx.purchaseOrder.create({
      data: {
        institutionId,
        divisionId: data.divisionId || null,
        poNumber: genDocNumber("PO"),
        supplierId: data.supplierId,
        purchaseRequestId: data.purchaseRequestId || null,
        expectedDate: data.expectedDate ? new Date(data.expectedDate) : null,
        status: "ORDERED",
        totalAmount,
        notes: data.notes?.trim() || null,
        createdByUserId: actorUserId || null,
        items: { create: lineItems },
      },
      include: {
        supplier: { select: { id: true, name: true } },
        items: true,
      },
    });
  });

  await writeInventoryAudit(institutionId, actorUserId, "PURCHASE_ORDER_CREATED", "PURCHASE_ORDER", created.id, {
    poNumber: created.poNumber,
    totalAmount: toNum(created.totalAmount),
  });

  return created;
}

export async function receiveGoodsNote(
  institutionId: string,
  data: {
    purchaseOrderId: string;
    receivedByName: string;
    invoiceNumber?: string;
    notes?: string;
    items: Array<{ poItemId: string; quantityReceived: number }>;
  },
  actorUserId?: string
) {
  if (!data.purchaseOrderId || !Array.isArray(data.items) || data.items.length === 0) {
    throw new Error("Purchase Order ID and received item quantities are required.");
  }

  const grn = await db.$transaction(async (tx: any) => {
    const po = await tx.purchaseOrder.findFirst({
      where: { id: data.purchaseOrderId, institutionId },
      include: { items: true },
    });
    if (!po) throw new Error("Purchase order not found or access denied.");
    if (po.status === "CANCELLED" || po.status === "RECEIVED") {
      throw new Error(`Purchase order '${po.poNumber}' is already ${po.status}.`);
    }

    const receivedSummary: any[] = [];
    for (const entry of data.items) {
      const qty = toNum(entry.quantityReceived, 0);
      if (qty <= 0) continue;
      const poItem = po.items.find((i: any) => i.id === entry.poItemId);
      if (!poItem) throw new Error(`PO item '${entry.poItemId}' not found on ${po.poNumber}.`);

      const remaining = round2(toNum(poItem.quantityOrdered) - toNum(poItem.quantityReceived));
      if (qty > remaining + 0.001) {
        throw new Error(
          `Cannot receive ${qty} for '${poItem.itemName}'; only ${Math.max(0, remaining)} remaining on ${po.poNumber}.`
        );
      }

      const nextReceived = round2(toNum(poItem.quantityReceived) + qty);
      await tx.purchaseOrderItem.update({
        where: { id: poItem.id },
        data: { quantityReceived: nextReceived },
      });

      if (poItem.itemId) {
        if (typeof tx.$queryRaw === "function") {
          await tx.$queryRaw`
            SELECT id FROM inventory_items
            WHERE id::text = ${poItem.itemId} AND "institutionId" = ${institutionId}
            FOR UPDATE
          `;
        }
        const invItem = await tx.inventoryItem.findFirst({
          where: { id: poItem.itemId, institutionId },
        });
        if (invItem) {
          const nextStock = round2(toNum(invItem.currentStock) + qty);
          await tx.inventoryItem.update({
            where: { id: invItem.id },
            data: { currentStock: nextStock, unitCost: poItem.unitCost },
          });
          await tx.inventoryStockMovement.create({
            data: {
              institutionId,
              itemId: invItem.id,
              movementType: "INWARD",
              quantity: qty,
              balanceAfter: nextStock,
              unitCost: poItem.unitCost,
              toLocation: invItem.location,
              referenceNumber: po.poNumber,
              purchaseOrderId: po.id,
              notes: `GRN inward against ${po.poNumber}`,
              recordedByUserId: actorUserId || null,
            },
          });
        }
      }

      receivedSummary.push({
        poItemId: poItem.id,
        itemId: poItem.itemId,
        itemName: poItem.itemName,
        quantityReceived: qty,
      });
    }

    if (receivedSummary.length === 0) {
      throw new Error("Specify at least one positive quantity to receive.");
    }

    const updatedPoItems = await tx.purchaseOrderItem.findMany({
      where: { purchaseOrderId: po.id, institutionId },
    });
    const allReceived = updatedPoItems.every(
      (i: any) => toNum(i.quantityReceived) >= toNum(i.quantityOrdered)
    );
    await tx.purchaseOrder.update({
      where: { id: po.id },
      data: { status: allReceived ? "RECEIVED" : "PARTIAL" },
    });

    return tx.goodsReceiptNote.create({
      data: {
        institutionId,
        grnNumber: genDocNumber("GRN"),
        purchaseOrderId: po.id,
        receivedByUserId: actorUserId || null,
        receivedByName: data.receivedByName?.trim() || "Store Officer",
        invoiceNumber: data.invoiceNumber?.trim() || null,
        itemsReceivedJson: JSON.stringify(receivedSummary),
        notes: data.notes?.trim() || null,
      },
    });
  });

  await writeInventoryAudit(institutionId, actorUserId, "GOODS_RECEIPT_RECORDED", "GRN", grn.id, {
    grnNumber: grn.grnNumber,
    purchaseOrderId: data.purchaseOrderId,
  });

  return grn;
}

export async function getFixedAssets(
  institutionId: string,
  filters?: { status?: string; search?: string; divisionId?: string }
) {
  const where: any = {
    institutionId,
    ...(filters?.status && filters.status !== "ALL" ? { status: filters.status } : {}),
    ...(filters?.divisionId ? { divisionId: filters.divisionId } : {}),
  };
  if (filters?.search?.trim()) {
    const q = filters.search.trim();
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { assetTag: { contains: q, mode: "insensitive" } },
      { serialNumber: { contains: q, mode: "insensitive" } },
      { location: { contains: q, mode: "insensitive" } },
    ];
  }

  const rows = await db.fixedAsset.findMany({
    where,
    include: {
      category: { select: { id: true, name: true } },
      supplier: { select: { id: true, name: true } },
      maintenances: { orderBy: { maintenanceDate: "desc" }, take: 5 },
    },
    orderBy: { createdAt: "desc" },
    take: 250,
  });

  return rows.map((a) => ({
    ...a,
    purchaseCost: a.purchaseCost !== null ? toNum(a.purchaseCost) : null,
    maintenances: a.maintenances.map((m) => ({ ...m, cost: toNum(m.cost) })),
  }));
}

export async function createFixedAsset(
  institutionId: string,
  data: {
    assetTag?: string;
    name: string;
    categoryId?: string | null;
    supplierId?: string | null;
    divisionId?: string | null;
    serialNumber?: string;
    modelNumber?: string;
    location?: string;
    assignedToName?: string;
    assignedDepartment?: string;
    purchaseDate?: string;
    purchaseCost?: number | null;
    warrantyExpiry?: string;
    condition?: string;
    notes?: string;
  },
  actorUserId?: string
) {
  if (!data.name?.trim()) throw new Error("Asset name is required.");
  const assetTag = (data.assetTag?.trim() || genDocNumber("AST")).toUpperCase();
  const dup = await db.fixedAsset.findFirst({ where: { institutionId, assetTag } });
  if (dup) throw new Error(`Asset tag '${assetTag}' already exists.`);

  if (data.categoryId) {
    const cat = await db.inventoryCategory.findFirst({
      where: { id: data.categoryId, institutionId },
      select: { id: true },
    });
    if (!cat) throw new Error("Category not found in this institution.");
  }
  if (data.supplierId) {
    const sup = await db.inventorySupplier.findFirst({
      where: { id: data.supplierId, institutionId },
      select: { id: true },
    });
    if (!sup) throw new Error("Supplier not found in this institution.");
  }

  const created = await db.fixedAsset.create({
    data: {
      institutionId,
      divisionId: data.divisionId || null,
      categoryId: data.categoryId || null,
      supplierId: data.supplierId || null,
      assetTag,
      name: data.name.trim(),
      serialNumber: data.serialNumber?.trim() || null,
      modelNumber: data.modelNumber?.trim() || null,
      location: data.location?.trim() || null,
      assignedToName: data.assignedToName?.trim() || null,
      assignedDepartment: data.assignedDepartment?.trim() || null,
      purchaseDate: data.purchaseDate ? new Date(data.purchaseDate) : null,
      purchaseCost:
        data.purchaseCost !== undefined && data.purchaseCost !== null
          ? Math.max(0, toNum(data.purchaseCost))
          : null,
      warrantyExpiry: data.warrantyExpiry ? new Date(data.warrantyExpiry) : null,
      condition: data.condition?.trim().toUpperCase() || "GOOD",
      status: "ACTIVE",
      notes: data.notes?.trim() || null,
    },
  });

  await writeInventoryAudit(institutionId, actorUserId, "FIXED_ASSET_CREATED", "FIXED_ASSET", created.id, {
    assetTag: created.assetTag,
    name: created.name,
  });

  return created;
}

export async function recordAssetMaintenance(
  institutionId: string,
  data: {
    assetId: string;
    maintenanceDate?: string;
    maintenanceType?: string;
    vendorName?: string;
    cost?: number;
    summary: string;
    nextDueDate?: string;
    status?: string;
  },
  actorUserId?: string
) {
  if (!data.assetId || !data.summary?.trim()) {
    throw new Error("Asset ID and maintenance summary are required.");
  }

  const created = await db.$transaction(async (tx: any) => {
    const asset = await tx.fixedAsset.findFirst({
      where: { id: data.assetId, institutionId },
    });
    if (!asset) throw new Error("Fixed asset not found or access denied.");

    const status = (data.status || "SCHEDULED").toUpperCase();
    const log = await tx.assetMaintenanceLog.create({
      data: {
        institutionId,
        assetId: asset.id,
        maintenanceDate: data.maintenanceDate ? new Date(data.maintenanceDate) : new Date(),
        maintenanceType: (data.maintenanceType || "REPAIR").toUpperCase(),
        vendorName: data.vendorName?.trim() || null,
        cost: Math.max(0, toNum(data.cost, 0)),
        summary: data.summary.trim(),
        nextDueDate: data.nextDueDate ? new Date(data.nextDueDate) : null,
        status,
        recordedByUserId: actorUserId || null,
      },
      include: { asset: { select: { id: true, assetTag: true, name: true } } },
    });

    await tx.fixedAsset.update({
      where: { id: asset.id },
      data: { status: status === "COMPLETED" ? "ACTIVE" : "IN_MAINTENANCE" },
    });

    return log;
  });

  await writeInventoryAudit(institutionId, actorUserId, "ASSET_MAINTENANCE_LOGGED", "FIXED_ASSET", data.assetId, {
    summary: data.summary,
    status: created.status,
  });

  return { ...created, cost: toNum(created.cost) };
}

export async function updateAssetMaintenanceStatus(
  institutionId: string,
  maintenanceId: string,
  status: "SCHEDULED" | "IN_PROGRESS" | "COMPLETED",
  actorUserId?: string
) {
  const updated = await db.$transaction(async (tx: any) => {
    const existing = await tx.assetMaintenanceLog.findFirst({
      where: { id: maintenanceId, institutionId },
    });
    if (!existing) throw new Error("Maintenance log not found.");

    const log = await tx.assetMaintenanceLog.update({
      where: { id: maintenanceId },
      data: { status },
    });

    await tx.fixedAsset.update({
      where: { id: existing.assetId },
      data: { status: status === "COMPLETED" ? "ACTIVE" : "IN_MAINTENANCE" },
    });
    return log;
  });

  await writeInventoryAudit(institutionId, actorUserId, "ASSET_MAINTENANCE_UPDATED", "ASSET_MAINTENANCE", maintenanceId, {
    status,
  });
  return updated;
}

export async function getAssetMaintenanceLogs(institutionId: string) {
  const rows = await db.assetMaintenanceLog.findMany({
    where: { institutionId },
    include: { asset: { select: { id: true, assetTag: true, name: true, location: true } } },
    orderBy: { maintenanceDate: "desc" },
    take: 200,
  });
  return rows.map((r) => ({ ...r, cost: toNum(r.cost) }));
}

export async function getInventoryOverview(institutionId: string, divisionId?: string) {
  const [items, openPrs, openPos, assets, openMaint] = await Promise.all([
    getInventoryItems(institutionId, { divisionId }),
    db.purchaseRequest.count({ where: { institutionId, status: "PENDING" } }),
    db.purchaseOrder.count({ where: { institutionId, status: { in: ["ORDERED", "PARTIAL"] } } }),
    db.fixedAsset.count({ where: { institutionId, status: { not: "DISPOSED" } } }),
    db.assetMaintenanceLog.count({
      where: { institutionId, status: { in: ["SCHEDULED", "IN_PROGRESS"] } },
    }),
  ]);

  const lowStockItems = items.filter((i) => i.isLowStock);
  const totalStockValue = round2(items.reduce((s, i) => s + i.stockValue, 0));

  return {
    totalSkus: items.length,
    lowStockCount: lowStockItems.length,
    lowStockItems,
    totalStockValue,
    pendingPurchaseRequests: openPrs,
    openPurchaseOrders: openPos,
    activeFixedAssets: assets,
    openAssetMaintenance: openMaint,
  };
}
