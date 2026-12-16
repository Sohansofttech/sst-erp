-- Rollback for Phase 7: drops only objects created by 20261216_phase7_inventory_and_transport_normalization.

BEGIN;

DROP INDEX IF EXISTS "transport_allocations_institutionId_vehicleId_idx";
DROP INDEX IF EXISTS "transport_allocations_institutionId_routeId_idx";

ALTER TABLE "transport_allocations"
  DROP COLUMN IF EXISTS "stopId",
  DROP COLUMN IF EXISTS "vehicleId",
  DROP COLUMN IF EXISTS "routeId";

DROP TABLE IF EXISTS "transport_maintenance_logs";
DROP TABLE IF EXISTS "transport_route_stops";
DROP TABLE IF EXISTS "transport_routes";
DROP TABLE IF EXISTS "transport_vehicles";

DROP TABLE IF EXISTS "asset_maintenance_logs";
DROP TABLE IF EXISTS "fixed_assets";
DROP TABLE IF EXISTS "inventory_stock_movements";
DROP TABLE IF EXISTS "goods_receipt_notes";
DROP TABLE IF EXISTS "purchase_order_items";
DROP TABLE IF EXISTS "purchase_orders";
DROP TABLE IF EXISTS "purchase_requests";
DROP TABLE IF EXISTS "inventory_items";
DROP TABLE IF EXISTS "inventory_suppliers";
DROP TABLE IF EXISTS "inventory_categories";

COMMIT;
