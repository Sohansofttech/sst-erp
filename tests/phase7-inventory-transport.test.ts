import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { computeVehicleExpiryAlerts } from "../lib/services/transport.service";
import {
  canAccessAdminPage,
  getDefaultPermissionsForRole,
  PERMISSIONS,
} from "../lib/security/rbac";

const ROOT = process.cwd();

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function mockModules(mocks: Record<string, unknown>) {
  const m = Module as any;
  const origLoad = m._load;
  m._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request in mocks) return mocks[request];
    return origLoad.call(this, request, parent, isMain);
  };
  return () => {
    m._load = origLoad;
  };
}

test("Phase 7 Prisma schema and migration SQL define normalized Inventory, Procurement, Assets, and Transport tables with RLS", () => {
  const schema = readWorkspaceFile("prisma/schema.prisma");
  for (const model of [
    "model InventoryCategory",
    "model InventorySupplier",
    "model InventoryItem",
    "model InventoryStockMovement",
    "model PurchaseRequest",
    "model PurchaseOrder",
    "model PurchaseOrderItem",
    "model GoodsReceiptNote",
    "model FixedAsset",
    "model AssetMaintenanceLog",
    "model TransportVehicle",
    "model TransportRoute",
    "model TransportRouteStop",
    "model TransportMaintenanceLog",
  ]) {
    assert.ok(schema.includes(model), `Missing ${model} in prisma/schema.prisma`);
  }

  const migrationSql = readWorkspaceFile(
    "prisma/migrations/20261216_phase7_inventory_and_transport_normalization/migration.sql"
  );
  const sqlWithoutComments = migrationSql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  assert.equal(/\bDROP\b/i.test(sqlWithoutComments), false);
  assert.match(migrationSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migrationSql, /REVOKE ALL ON TABLE public\.%I FROM anon/);
  assert.match(migrationSql, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.%I TO erp_app_user/);

  const instService = readWorkspaceFile("lib/services/institution-admin.service.ts");
  assert.equal(instService.includes("transport_catalog:"), false);
  assert.equal(instService.includes("transport_maintenance:"), false);
});

test("computeStockDelta enforces INWARD, ISSUE, RETURN, TRANSFER, and ADJUSTMENT stock invariants", async () => {
  const { computeStockDelta } = await import("../lib/services/inventory.service");
  assert.deepEqual(computeStockDelta(10, "INWARD", 5), { nextStock: 15, signedDelta: 5 });
  assert.deepEqual(computeStockDelta(10, "RETURN", 2), { nextStock: 12, signedDelta: 2 });
  assert.deepEqual(computeStockDelta(10, "ISSUE", 4), { nextStock: 6, signedDelta: -4 });
  assert.deepEqual(computeStockDelta(10, "TRANSFER", 3), { nextStock: 10, signedDelta: 0 });
  assert.deepEqual(computeStockDelta(10, "ADJUSTMENT", -3), { nextStock: 7, signedDelta: -3 });

  assert.throws(() => computeStockDelta(3, "ISSUE", 5), /Insufficient stock/);
  assert.throws(() => computeStockDelta(3, "TRANSFER", 5), /Insufficient stock/);
  assert.throws(() => computeStockDelta(3, "ADJUSTMENT", -5), /negative stock/);
});

test("receiveGoodsNote updates PO status and increments stock atomically inside $transaction", async () => {
  const INST_ID = "inst-inv-test";
  let itemStock = 4;
  let poStatus = "ORDERED";
  let poQtyReceived = 0;
  let movementCreated = false;

  const db = {
    $transaction: async (cb: (tx: any) => Promise<any>) => {
      const tx = {
        $queryRaw: async () => [{ id: "item-1" }],
        purchaseOrder: {
          findFirst: async () => ({
            id: "po-1",
            institutionId: INST_ID,
            poNumber: "PO-TEST-01",
            status: poStatus,
            items: [
              {
                id: "poi-1",
                itemId: "item-1",
                itemName: "Whiteboard Markers",
                quantityOrdered: 10,
                quantityReceived: poQtyReceived,
                unitCost: 25,
              },
            ],
          }),
          update: async ({ data }: any) => {
            poStatus = data.status;
            return {};
          },
        },
        purchaseOrderItem: {
          update: async ({ data }: any) => {
            poQtyReceived = data.quantityReceived;
            return {};
          },
          findMany: async () => [{ quantityOrdered: 10, quantityReceived: poQtyReceived }],
        },
        inventoryItem: {
          findFirst: async () => ({
            id: "item-1",
            institutionId: INST_ID,
            currentStock: itemStock,
            location: "Main Store",
          }),
          update: async ({ data }: any) => {
            itemStock = data.currentStock;
            return {};
          },
        },
        inventoryStockMovement: {
          create: async () => {
            movementCreated = true;
            return {};
          },
        },
        goodsReceiptNote: {
          create: async ({ data }: any) => ({ id: "grn-1", ...data }),
        },
      };
      return cb(tx);
    },
    $executeRawUnsafe: async () => 1,
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: db, db },
    "../db": { __esModule: true, default: db, db },
  });

  try {
    const invPath = require.resolve("../lib/services/inventory.service");
    delete require.cache[invPath];
    const inv = await import("../lib/services/inventory.service?mocked=" + Date.now());
    const grn = await inv.receiveGoodsNote(INST_ID, {
      purchaseOrderId: "po-1",
      receivedByName: "Store Officer",
      items: [{ poItemId: "poi-1", quantityReceived: 10 }],
    });
    assert.equal(grn.id, "grn-1");
    assert.equal(itemStock, 14);
    assert.equal(poStatus, "RECEIVED");
    assert.equal(movementCreated, true);
  } finally {
    restore();
  }
});

test("computeVehicleExpiryAlerts flags expired and soon-expiring insurance, permit, fitness, and PUC documents", () => {
  const asOf = new Date("2026-12-16T00:00:00.000Z");
  const alerts = computeVehicleExpiryAlerts(
    [
      {
        id: "veh-1",
        vehicleNumber: "KA-01-F-4921",
        insuranceExpiry: "2026-12-10", // expired 6 days ago
        permitExpiry: "2026-12-30", // 14 days remaining
        fitnessExpiry: "2027-06-01", // outside 30-day window
        pucExpiry: "2026-12-16", // due today (0 days)
      },
    ],
    30,
    asOf
  );

  assert.equal(alerts.length, 3);
  assert.equal(alerts[0].documentType, "INSURANCE");
  assert.equal(alerts[0].severity, "EXPIRED");
  assert.equal(alerts[1].documentType, "PUC");
  assert.equal(alerts[1].severity, "EXPIRING_SOON");
  assert.equal(alerts[2].documentType, "PERMIT");
  assert.equal(alerts[2].daysRemaining, 14);
});

test("INVENTORY_STAFF RBAC and Phase 7 UI/API wiring are properly configured", () => {
  const invPerms = getDefaultPermissionsForRole("INVENTORY_STAFF");
  assert.equal(canAccessAdminPage("INVENTORY_STAFF", invPerms, "/admin/inventory"), true);
  assert.equal(canAccessAdminPage("INVENTORY_STAFF", invPerms, "/admin/fees"), false);
  assert.ok(invPerms.includes(PERMISSIONS.INVENTORY_READ));
  assert.ok(invPerms.includes(PERMISSIONS.INVENTORY_WRITE));

  const invPage = readWorkspaceFile("app/admin/inventory/page.tsx");
  assert.match(invPage, /Stock Ledger History/);
  assert.match(invPage, /Purchase Requests/);
  assert.match(invPage, /Receive GRN/);
  assert.match(invPage, /Fixed Asset Register/);

  const transPage = readWorkspaceFile("app/admin/transport/page.tsx");
  assert.match(transPage, /Compliance Alerts/);
  assert.match(transPage, /Route Roster/);
  assert.match(transPage, /window\.print\(\)/);
});
