-- Phase 7: Inventory, Assets, Procurement (Module 14) & Transport Normalization (Module 13)
-- Purely additive, idempotent DDL (IF NOT EXISTS guards, no DROP/DELETE/TRUNCATE).
-- Note: institutionId and userId-like fields use TEXT to match live legacy institutions/users tables.

-- ============================================================================
-- PART A: INVENTORY, ASSETS & PROCUREMENT
-- ============================================================================

CREATE TABLE IF NOT EXISTS "inventory_categories" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "description" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_categories_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "inventory_categories_id_institutionId_key"
  ON "inventory_categories"("id", "institutionId");
CREATE UNIQUE INDEX IF NOT EXISTS "inventory_categories_institutionId_code_key"
  ON "inventory_categories"("institutionId", "code");
CREATE INDEX IF NOT EXISTS "inventory_categories_institutionId_isActive_idx"
  ON "inventory_categories"("institutionId", "isActive");

CREATE TABLE IF NOT EXISTS "inventory_suppliers" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT,
  "contactPerson" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "gstNumber" TEXT,
  "address" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_suppliers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "inventory_suppliers_id_institutionId_key"
  ON "inventory_suppliers"("id", "institutionId");
CREATE UNIQUE INDEX IF NOT EXISTS "inventory_suppliers_institutionId_name_key"
  ON "inventory_suppliers"("institutionId", "name");
CREATE INDEX IF NOT EXISTS "inventory_suppliers_institutionId_isActive_idx"
  ON "inventory_suppliers"("institutionId", "isActive");

CREATE TABLE IF NOT EXISTS "inventory_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "divisionId" UUID,
  "categoryId" UUID,
  "preferredSupplierId" UUID,
  "sku" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "unit" TEXT NOT NULL DEFAULT 'PCS',
  "currentStock" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  "minStockLevel" DECIMAL(12,2) NOT NULL DEFAULT 5.00,
  "reorderQuantity" DECIMAL(12,2) NOT NULL DEFAULT 10.00,
  "unitCost" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  "location" TEXT,
  "description" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_items_categoryId_institutionId_fkey"
    FOREIGN KEY ("categoryId", "institutionId")
    REFERENCES "inventory_categories"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "inventory_items_preferredSupplierId_institutionId_fkey"
    FOREIGN KEY ("preferredSupplierId", "institutionId")
    REFERENCES "inventory_suppliers"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "inventory_items_id_institutionId_key"
  ON "inventory_items"("id", "institutionId");
CREATE UNIQUE INDEX IF NOT EXISTS "inventory_items_institutionId_sku_key"
  ON "inventory_items"("institutionId", "sku");
CREATE INDEX IF NOT EXISTS "inventory_items_institutionId_isActive_idx"
  ON "inventory_items"("institutionId", "isActive");
CREATE INDEX IF NOT EXISTS "inventory_items_institutionId_categoryId_idx"
  ON "inventory_items"("institutionId", "categoryId");
CREATE INDEX IF NOT EXISTS "inventory_items_institutionId_divisionId_idx"
  ON "inventory_items"("institutionId", "divisionId");

CREATE TABLE IF NOT EXISTS "purchase_requests" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "divisionId" UUID,
  "requestNumber" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "department" TEXT,
  "requestedByUserId" TEXT,
  "requestedByName" TEXT NOT NULL,
  "neededByDate" DATE,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "itemsJson" TEXT NOT NULL,
  "estimatedTotal" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  "notes" TEXT,
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "purchase_requests_id_institutionId_key"
  ON "purchase_requests"("id", "institutionId");
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_requests_institutionId_requestNumber_key"
  ON "purchase_requests"("institutionId", "requestNumber");
CREATE INDEX IF NOT EXISTS "purchase_requests_institutionId_status_idx"
  ON "purchase_requests"("institutionId", "status");

CREATE TABLE IF NOT EXISTS "purchase_orders" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "divisionId" UUID,
  "poNumber" TEXT NOT NULL,
  "supplierId" UUID NOT NULL,
  "purchaseRequestId" UUID,
  "orderDate" DATE NOT NULL DEFAULT CURRENT_DATE,
  "expectedDate" DATE,
  "status" TEXT NOT NULL DEFAULT 'ORDERED',
  "totalAmount" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  "notes" TEXT,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_orders_supplierId_institutionId_fkey"
    FOREIGN KEY ("supplierId", "institutionId")
    REFERENCES "inventory_suppliers"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "purchase_orders_purchaseRequestId_institutionId_fkey"
    FOREIGN KEY ("purchaseRequestId", "institutionId")
    REFERENCES "purchase_requests"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "purchase_orders_id_institutionId_key"
  ON "purchase_orders"("id", "institutionId");
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_orders_institutionId_poNumber_key"
  ON "purchase_orders"("institutionId", "poNumber");
CREATE INDEX IF NOT EXISTS "purchase_orders_institutionId_status_idx"
  ON "purchase_orders"("institutionId", "status");
CREATE INDEX IF NOT EXISTS "purchase_orders_institutionId_supplierId_idx"
  ON "purchase_orders"("institutionId", "supplierId");

CREATE TABLE IF NOT EXISTS "purchase_order_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "purchaseOrderId" UUID NOT NULL,
  "itemId" UUID,
  "itemName" TEXT NOT NULL,
  "quantityOrdered" DECIMAL(12,2) NOT NULL,
  "quantityReceived" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  "unitCost" DECIMAL(12,2) NOT NULL,
  "lineTotal" DECIMAL(12,2) NOT NULL,
  CONSTRAINT "purchase_order_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_order_items_purchaseOrderId_institutionId_fkey"
    FOREIGN KEY ("purchaseOrderId", "institutionId")
    REFERENCES "purchase_orders"("id", "institutionId")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "purchase_order_items_itemId_institutionId_fkey"
    FOREIGN KEY ("itemId", "institutionId")
    REFERENCES "inventory_items"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "purchase_order_items_id_institutionId_key"
  ON "purchase_order_items"("id", "institutionId");
CREATE INDEX IF NOT EXISTS "purchase_order_items_institutionId_purchaseOrderId_idx"
  ON "purchase_order_items"("institutionId", "purchaseOrderId");

CREATE TABLE IF NOT EXISTS "goods_receipt_notes" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "grnNumber" TEXT NOT NULL,
  "purchaseOrderId" UUID NOT NULL,
  "receivedDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "receivedByUserId" TEXT,
  "receivedByName" TEXT NOT NULL,
  "invoiceNumber" TEXT,
  "itemsReceivedJson" TEXT NOT NULL,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "goods_receipt_notes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "goods_receipt_notes_purchaseOrderId_institutionId_fkey"
    FOREIGN KEY ("purchaseOrderId", "institutionId")
    REFERENCES "purchase_orders"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "goods_receipt_notes_id_institutionId_key"
  ON "goods_receipt_notes"("id", "institutionId");
CREATE UNIQUE INDEX IF NOT EXISTS "goods_receipt_notes_institutionId_grnNumber_key"
  ON "goods_receipt_notes"("institutionId", "grnNumber");
CREATE INDEX IF NOT EXISTS "goods_receipt_notes_institutionId_purchaseOrderId_idx"
  ON "goods_receipt_notes"("institutionId", "purchaseOrderId");

CREATE TABLE IF NOT EXISTS "inventory_stock_movements" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "itemId" UUID NOT NULL,
  "movementType" TEXT NOT NULL,
  "quantity" DECIMAL(12,2) NOT NULL,
  "balanceAfter" DECIMAL(12,2) NOT NULL,
  "unitCost" DECIMAL(12,2),
  "fromLocation" TEXT,
  "toLocation" TEXT,
  "issuedToName" TEXT,
  "issuedToDepartment" TEXT,
  "referenceNumber" TEXT,
  "purchaseOrderId" UUID,
  "notes" TEXT,
  "recordedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_stock_movements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_stock_movements_itemId_institutionId_fkey"
    FOREIGN KEY ("itemId", "institutionId")
    REFERENCES "inventory_items"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "inventory_stock_movements_purchaseOrderId_institutionId_fkey"
    FOREIGN KEY ("purchaseOrderId", "institutionId")
    REFERENCES "purchase_orders"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "inventory_stock_movements_id_institutionId_key"
  ON "inventory_stock_movements"("id", "institutionId");
CREATE INDEX IF NOT EXISTS "inventory_stock_movements_institutionId_itemId_createdAt_idx"
  ON "inventory_stock_movements"("institutionId", "itemId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "inventory_stock_movements_institutionId_movementType_idx"
  ON "inventory_stock_movements"("institutionId", "movementType");

CREATE TABLE IF NOT EXISTS "fixed_assets" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "divisionId" UUID,
  "categoryId" UUID,
  "supplierId" UUID,
  "assetTag" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "serialNumber" TEXT,
  "modelNumber" TEXT,
  "location" TEXT,
  "assignedToName" TEXT,
  "assignedDepartment" TEXT,
  "purchaseDate" DATE,
  "purchaseCost" DECIMAL(12,2),
  "warrantyExpiry" DATE,
  "condition" TEXT NOT NULL DEFAULT 'GOOD',
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fixed_assets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fixed_assets_categoryId_institutionId_fkey"
    FOREIGN KEY ("categoryId", "institutionId")
    REFERENCES "inventory_categories"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "fixed_assets_supplierId_institutionId_fkey"
    FOREIGN KEY ("supplierId", "institutionId")
    REFERENCES "inventory_suppliers"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "fixed_assets_id_institutionId_key"
  ON "fixed_assets"("id", "institutionId");
CREATE UNIQUE INDEX IF NOT EXISTS "fixed_assets_institutionId_assetTag_key"
  ON "fixed_assets"("institutionId", "assetTag");
CREATE INDEX IF NOT EXISTS "fixed_assets_institutionId_status_idx"
  ON "fixed_assets"("institutionId", "status");
CREATE INDEX IF NOT EXISTS "fixed_assets_institutionId_divisionId_idx"
  ON "fixed_assets"("institutionId", "divisionId");

CREATE TABLE IF NOT EXISTS "asset_maintenance_logs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "assetId" UUID NOT NULL,
  "maintenanceDate" DATE NOT NULL,
  "maintenanceType" TEXT NOT NULL DEFAULT 'REPAIR',
  "vendorName" TEXT,
  "cost" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  "summary" TEXT NOT NULL,
  "nextDueDate" DATE,
  "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
  "recordedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "asset_maintenance_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "asset_maintenance_logs_assetId_institutionId_fkey"
    FOREIGN KEY ("assetId", "institutionId")
    REFERENCES "fixed_assets"("id", "institutionId")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "asset_maintenance_logs_id_institutionId_key"
  ON "asset_maintenance_logs"("id", "institutionId");
CREATE INDEX IF NOT EXISTS "asset_maintenance_logs_institutionId_assetId_status_idx"
  ON "asset_maintenance_logs"("institutionId", "assetId", "status");

-- ============================================================================
-- PART B: NORMALIZED TRANSPORT MANAGEMENT
-- ============================================================================

CREATE TABLE IF NOT EXISTS "transport_vehicles" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "vehicleNumber" TEXT NOT NULL,
  "vehicleType" TEXT NOT NULL DEFAULT 'BUS',
  "makeModel" TEXT,
  "seatingCapacity" INTEGER NOT NULL DEFAULT 40,
  "driverName" TEXT NOT NULL,
  "driverContact" TEXT,
  "driverLicenseNumber" TEXT,
  "attendantName" TEXT,
  "attendantContact" TEXT,
  "insuranceNumber" TEXT,
  "insuranceExpiry" DATE,
  "permitNumber" TEXT,
  "permitExpiry" DATE,
  "fitnessExpiry" DATE,
  "pucExpiry" DATE,
  "gpsDeviceId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "transport_vehicles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "transport_vehicles_id_institutionId_key"
  ON "transport_vehicles"("id", "institutionId");
CREATE UNIQUE INDEX IF NOT EXISTS "transport_vehicles_institutionId_vehicleNumber_key"
  ON "transport_vehicles"("institutionId", "vehicleNumber");
CREATE INDEX IF NOT EXISTS "transport_vehicles_institutionId_status_idx"
  ON "transport_vehicles"("institutionId", "status");

CREATE TABLE IF NOT EXISTS "transport_routes" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "divisionId" UUID,
  "routeNumber" TEXT NOT NULL,
  "routeName" TEXT NOT NULL,
  "vehicleId" UUID,
  "startPoint" TEXT,
  "endPoint" TEXT,
  "morningStartTime" TEXT,
  "eveningStartTime" TEXT,
  "monthlyFee" DECIMAL(10,2),
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "transport_routes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "transport_routes_vehicleId_institutionId_fkey"
    FOREIGN KEY ("vehicleId", "institutionId")
    REFERENCES "transport_vehicles"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "transport_routes_id_institutionId_key"
  ON "transport_routes"("id", "institutionId");
CREATE UNIQUE INDEX IF NOT EXISTS "transport_routes_institutionId_routeNumber_key"
  ON "transport_routes"("institutionId", "routeNumber");
CREATE INDEX IF NOT EXISTS "transport_routes_institutionId_status_idx"
  ON "transport_routes"("institutionId", "status");

CREATE TABLE IF NOT EXISTS "transport_route_stops" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "routeId" UUID NOT NULL,
  "stopOrder" INTEGER NOT NULL,
  "stopName" TEXT NOT NULL,
  "pickupTime" TEXT,
  "dropTime" TEXT,
  "landmark" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "transport_route_stops_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "transport_route_stops_routeId_institutionId_fkey"
    FOREIGN KEY ("routeId", "institutionId")
    REFERENCES "transport_routes"("id", "institutionId")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "transport_route_stops_id_institutionId_key"
  ON "transport_route_stops"("id", "institutionId");
CREATE UNIQUE INDEX IF NOT EXISTS "transport_route_stops_routeId_stopOrder_key"
  ON "transport_route_stops"("routeId", "stopOrder");
CREATE INDEX IF NOT EXISTS "transport_route_stops_institutionId_routeId_idx"
  ON "transport_route_stops"("institutionId", "routeId");

CREATE TABLE IF NOT EXISTS "transport_maintenance_logs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "institutionId" TEXT NOT NULL,
  "vehicleId" UUID,
  "vehicleNumber" TEXT NOT NULL,
  "maintenanceType" TEXT NOT NULL DEFAULT 'ROUTINE',
  "summary" TEXT NOT NULL,
  "cost" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  "serviceDate" DATE NOT NULL DEFAULT CURRENT_DATE,
  "nextServiceDate" DATE,
  "vendorName" TEXT,
  "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
  "recordedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "transport_maintenance_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "transport_maintenance_logs_vehicleId_institutionId_fkey"
    FOREIGN KEY ("vehicleId", "institutionId")
    REFERENCES "transport_vehicles"("id", "institutionId")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "transport_maintenance_logs_id_institutionId_key"
  ON "transport_maintenance_logs"("id", "institutionId");
CREATE INDEX IF NOT EXISTS "transport_maintenance_logs_institutionId_vehicleNumber_idx"
  ON "transport_maintenance_logs"("institutionId", "vehicleNumber");
CREATE INDEX IF NOT EXISTS "transport_maintenance_logs_institutionId_status_idx"
  ON "transport_maintenance_logs"("institutionId", "status");

-- Additive normalized references on existing transport_allocations table
ALTER TABLE "transport_allocations"
  ADD COLUMN IF NOT EXISTS "routeId" UUID,
  ADD COLUMN IF NOT EXISTS "vehicleId" UUID,
  ADD COLUMN IF NOT EXISTS "stopId" UUID;

CREATE INDEX IF NOT EXISTS "transport_allocations_institutionId_routeId_idx"
  ON "transport_allocations"("institutionId", "routeId");
CREATE INDEX IF NOT EXISTS "transport_allocations_institutionId_vehicleId_idx"
  ON "transport_allocations"("institutionId", "vehicleId");

-- ============================================================================
-- RLS, PUBLIC API REVOKE & RUNTIME ROLE GRANTS ON ALL 14 NEW TABLES
-- ============================================================================
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'inventory_categories',
    'inventory_suppliers',
    'inventory_items',
    'inventory_stock_movements',
    'purchase_requests',
    'purchase_orders',
    'purchase_order_items',
    'goods_receipt_notes',
    'fixed_assets',
    'asset_maintenance_logs',
    'transport_vehicles',
    'transport_routes',
    'transport_route_stops',
    'transport_maintenance_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', t);

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', t);
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO erp_app_user', t);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = t AND policyname = 'tenant_isolation_erp_user'
      ) THEN
        EXECUTE format(
          'CREATE POLICY tenant_isolation_erp_user ON public.%I FOR ALL TO erp_app_user USING ("institutionId"::text = current_setting(''app.current_tenant_id'', true)) WITH CHECK ("institutionId"::text = current_setting(''app.current_tenant_id'', true))',
          t
        );
      END IF;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_super_admin') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO erp_super_admin', t);
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = t AND policyname = 'super_admin_platform_all'
      ) THEN
        EXECUTE format(
          'CREATE POLICY super_admin_platform_all ON public.%I FOR ALL TO erp_super_admin USING (true) WITH CHECK (true)',
          t
        );
      END IF;
    END IF;
  END LOOP;
END
$$;
