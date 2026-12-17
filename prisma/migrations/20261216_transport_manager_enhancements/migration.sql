-- ============================================================================
-- Reconciled Migration: Transport Manager Portal Enhancements + Phase 7 Coexistence
-- Ensures clean, idempotent execution whether applied after Phase 7 or standalone.
-- Canonical vehicle capacity column: "seatingCapacity" (no duplicate "capacity").
-- ============================================================================

-- 1. Create new PR #164 tables first (drivers & attendants before vehicle FKs)
CREATE TABLE IF NOT EXISTS "transport_drivers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institutionId" TEXT NOT NULL,
    "staffId" UUID,
    "employeeId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "licenseNumber" TEXT NOT NULL,
    "licenseExpiry" TIMESTAMP(3),
    "badgeNumber" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transport_drivers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "transport_attendants" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institutionId" TEXT NOT NULL,
    "staffId" UUID,
    "employeeId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "badgeNumber" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transport_attendants_pkey" PRIMARY KEY ("id")
);

-- 2. Ensure shared tables exist and have all Phase 7 + Transport Manager columns
CREATE TABLE IF NOT EXISTS "transport_vehicles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institutionId" TEXT NOT NULL,
    "vehicleNumber" TEXT NOT NULL,
    "routeNumber" TEXT,
    "routeName" TEXT,
    "vehicleType" TEXT NOT NULL DEFAULT 'BUS',
    "makeModel" TEXT,
    "seatingCapacity" INTEGER NOT NULL DEFAULT 40,
    "driverId" UUID,
    "attendantId" UUID,
    "driverName" TEXT DEFAULT '',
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
    "registrationExpiry" TIMESTAMP(3),
    "gpsDeviceId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transport_vehicles_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "transport_vehicles"
    ADD COLUMN IF NOT EXISTS "routeNumber" TEXT,
    ADD COLUMN IF NOT EXISTS "routeName" TEXT,
    ADD COLUMN IF NOT EXISTS "driverId" UUID,
    ADD COLUMN IF NOT EXISTS "attendantId" UUID,
    ADD COLUMN IF NOT EXISTS "registrationExpiry" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "seatingCapacity" INTEGER NOT NULL DEFAULT 40;

ALTER TABLE "transport_vehicles"
    ALTER COLUMN "driverName" DROP NOT NULL,
    ALTER COLUMN "driverName" SET DEFAULT '';

CREATE TABLE IF NOT EXISTS "transport_vehicle_documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vehicleId" UUID NOT NULL,
    "documentType" TEXT NOT NULL,
    "title" TEXT,
    "fileName" TEXT,
    "fileUrl" TEXT,
    "fileSize" INTEGER,
    "expiryDate" TIMESTAMP(3),
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uploadedById" TEXT,

    CONSTRAINT "transport_vehicle_documents_pkey" PRIMARY KEY ("id")
);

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

    CONSTRAINT "transport_routes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "transport_stops" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "routeId" UUID NOT NULL,
    "stopNumber" INTEGER NOT NULL,
    "stopName" TEXT NOT NULL,
    "pickupTime" TEXT,
    "dropTime" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transport_stops_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "transport_schedules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "institutionId" TEXT NOT NULL,
    "routeId" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "attendantId" UUID,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transport_schedules_pkey" PRIMARY KEY ("id")
);

-- 3. Indexes
CREATE UNIQUE INDEX IF NOT EXISTS "transport_vehicles_id_institutionId_key" ON "transport_vehicles"("id", "institutionId");
CREATE UNIQUE INDEX IF NOT EXISTS "transport_vehicles_institutionId_vehicleNumber_key" ON "transport_vehicles"("institutionId", "vehicleNumber");
CREATE INDEX IF NOT EXISTS "transport_vehicles_institutionId_idx" ON "transport_vehicles"("institutionId");
CREATE INDEX IF NOT EXISTS "transport_vehicles_institutionId_status_idx" ON "transport_vehicles"("institutionId", "status");
CREATE INDEX IF NOT EXISTS "transport_vehicles_driverId_idx" ON "transport_vehicles"("driverId");
CREATE INDEX IF NOT EXISTS "transport_vehicles_attendantId_idx" ON "transport_vehicles"("attendantId");

CREATE INDEX IF NOT EXISTS "transport_vehicle_documents_vehicleId_idx" ON "transport_vehicle_documents"("vehicleId");
CREATE INDEX IF NOT EXISTS "transport_vehicle_documents_documentType_idx" ON "transport_vehicle_documents"("documentType");

CREATE UNIQUE INDEX IF NOT EXISTS "transport_drivers_institutionId_employeeId_key" ON "transport_drivers"("institutionId", "employeeId");
CREATE UNIQUE INDEX IF NOT EXISTS "transport_drivers_institutionId_licenseNumber_key" ON "transport_drivers"("institutionId", "licenseNumber");
CREATE INDEX IF NOT EXISTS "transport_drivers_institutionId_idx" ON "transport_drivers"("institutionId");
CREATE INDEX IF NOT EXISTS "transport_drivers_institutionId_status_idx" ON "transport_drivers"("institutionId", "status");

CREATE UNIQUE INDEX IF NOT EXISTS "transport_attendants_institutionId_employeeId_key" ON "transport_attendants"("institutionId", "employeeId");
CREATE INDEX IF NOT EXISTS "transport_attendants_institutionId_idx" ON "transport_attendants"("institutionId");
CREATE INDEX IF NOT EXISTS "transport_attendants_institutionId_status_idx" ON "transport_attendants"("institutionId", "status");

CREATE UNIQUE INDEX IF NOT EXISTS "transport_routes_id_institutionId_key" ON "transport_routes"("id", "institutionId");
CREATE UNIQUE INDEX IF NOT EXISTS "transport_routes_institutionId_routeNumber_key" ON "transport_routes"("institutionId", "routeNumber");
CREATE INDEX IF NOT EXISTS "transport_routes_institutionId_idx" ON "transport_routes"("institutionId");
CREATE INDEX IF NOT EXISTS "transport_routes_institutionId_status_idx" ON "transport_routes"("institutionId", "status");

CREATE INDEX IF NOT EXISTS "transport_stops_routeId_idx" ON "transport_stops"("routeId");
CREATE INDEX IF NOT EXISTS "transport_stops_routeId_stopNumber_idx" ON "transport_stops"("routeId", "stopNumber");

CREATE INDEX IF NOT EXISTS "transport_schedules_institutionId_idx" ON "transport_schedules"("institutionId");
CREATE INDEX IF NOT EXISTS "transport_schedules_institutionId_status_idx" ON "transport_schedules"("institutionId", "status");
CREATE INDEX IF NOT EXISTS "transport_schedules_vehicleId_idx" ON "transport_schedules"("vehicleId");
CREATE INDEX IF NOT EXISTS "transport_schedules_driverId_idx" ON "transport_schedules"("driverId");
CREATE INDEX IF NOT EXISTS "transport_schedules_routeId_idx" ON "transport_schedules"("routeId");

-- 4. Foreign Keys (idempotent guards)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_vehicles_institutionId_fkey') THEN
        ALTER TABLE "transport_vehicles" ADD CONSTRAINT "transport_vehicles_institutionId_fkey"
            FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_vehicles_driverId_fkey') THEN
        ALTER TABLE "transport_vehicles" ADD CONSTRAINT "transport_vehicles_driverId_fkey"
            FOREIGN KEY ("driverId") REFERENCES "transport_drivers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_vehicles_attendantId_fkey') THEN
        ALTER TABLE "transport_vehicles" ADD CONSTRAINT "transport_vehicles_attendantId_fkey"
            FOREIGN KEY ("attendantId") REFERENCES "transport_attendants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_vehicle_documents_vehicleId_fkey') THEN
        ALTER TABLE "transport_vehicle_documents" ADD CONSTRAINT "transport_vehicle_documents_vehicleId_fkey"
            FOREIGN KEY ("vehicleId") REFERENCES "transport_vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_drivers_institutionId_fkey') THEN
        ALTER TABLE "transport_drivers" ADD CONSTRAINT "transport_drivers_institutionId_fkey"
            FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_drivers_staffId_institutionId_fkey') THEN
        ALTER TABLE "transport_drivers" ADD CONSTRAINT "transport_drivers_staffId_institutionId_fkey"
            FOREIGN KEY ("staffId", "institutionId") REFERENCES "staff"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_attendants_institutionId_fkey') THEN
        ALTER TABLE "transport_attendants" ADD CONSTRAINT "transport_attendants_institutionId_fkey"
            FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_attendants_staffId_institutionId_fkey') THEN
        ALTER TABLE "transport_attendants" ADD CONSTRAINT "transport_attendants_staffId_institutionId_fkey"
            FOREIGN KEY ("staffId", "institutionId") REFERENCES "staff"("id", "institutionId") ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_routes_institutionId_fkey') THEN
        ALTER TABLE "transport_routes" ADD CONSTRAINT "transport_routes_institutionId_fkey"
            FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_stops_routeId_fkey') THEN
        ALTER TABLE "transport_stops" ADD CONSTRAINT "transport_stops_routeId_fkey"
            FOREIGN KEY ("routeId") REFERENCES "transport_routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_schedules_institutionId_fkey') THEN
        ALTER TABLE "transport_schedules" ADD CONSTRAINT "transport_schedules_institutionId_fkey"
            FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_schedules_routeId_fkey') THEN
        ALTER TABLE "transport_schedules" ADD CONSTRAINT "transport_schedules_routeId_fkey"
            FOREIGN KEY ("routeId") REFERENCES "transport_routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_schedules_vehicleId_fkey') THEN
        ALTER TABLE "transport_schedules" ADD CONSTRAINT "transport_schedules_vehicleId_fkey"
            FOREIGN KEY ("vehicleId") REFERENCES "transport_vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_schedules_driverId_fkey') THEN
        ALTER TABLE "transport_schedules" ADD CONSTRAINT "transport_schedules_driverId_fkey"
            FOREIGN KEY ("driverId") REFERENCES "transport_drivers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_schedules_attendantId_fkey') THEN
        ALTER TABLE "transport_schedules" ADD CONSTRAINT "transport_schedules_attendantId_fkey"
            FOREIGN KEY ("attendantId") REFERENCES "transport_attendants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;

-- 5. Additive lifecycle fields on transport_allocations
ALTER TABLE "transport_allocations"
    ADD COLUMN IF NOT EXISTS "startDate" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "endDate" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN IF NOT EXISTS "changeRequestReason" TEXT,
    ADD COLUMN IF NOT EXISTS "changeRequestedAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "changeApprovedBy" TEXT,
    ADD COLUMN IF NOT EXISTS "changeApprovedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "transport_allocations_institutionId_status_idx"
    ON "transport_allocations"("institutionId", "status");

-- 6. RLS & runtime role grants matching Phase 7 security posture
DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'transport_drivers',
        'transport_attendants',
        'transport_schedules'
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

    -- Child tables scoped via parent foreign key
    FOREACH t IN ARRAY ARRAY[
        'transport_vehicle_documents',
        'transport_stops'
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

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app_user') THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = 'public' AND tablename = 'transport_vehicle_documents' AND policyname = 'tenant_isolation_erp_user'
        ) THEN
            CREATE POLICY tenant_isolation_erp_user ON public."transport_vehicle_documents"
                FOR ALL TO erp_app_user
                USING (EXISTS (
                    SELECT 1 FROM public."transport_vehicles" v
                    WHERE v."id" = "vehicleId"
                      AND v."institutionId"::text = current_setting('app.current_tenant_id', true)
                ))
                WITH CHECK (EXISTS (
                    SELECT 1 FROM public."transport_vehicles" v
                    WHERE v."id" = "vehicleId"
                      AND v."institutionId"::text = current_setting('app.current_tenant_id', true)
                ));
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = 'public' AND tablename = 'transport_stops' AND policyname = 'tenant_isolation_erp_user'
        ) THEN
            CREATE POLICY tenant_isolation_erp_user ON public."transport_stops"
                FOR ALL TO erp_app_user
                USING (EXISTS (
                    SELECT 1 FROM public."transport_routes" r
                    WHERE r."id" = "routeId"
                      AND r."institutionId"::text = current_setting('app.current_tenant_id', true)
                ))
                WITH CHECK (EXISTS (
                    SELECT 1 FROM public."transport_routes" r
                    WHERE r."id" = "routeId"
                      AND r."institutionId"::text = current_setting('app.current_tenant_id', true)
                ));
        END IF;
    END IF;
END $$;
