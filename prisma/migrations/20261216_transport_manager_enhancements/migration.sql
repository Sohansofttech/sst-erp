-- CreateTable
CREATE TABLE "transport_vehicles" (
    "id" UUID NOT NULL,
    "institutionId" TEXT NOT NULL,
    "vehicleNumber" TEXT NOT NULL,
    "routeNumber" TEXT,
    "routeName" TEXT,
    "capacity" INTEGER NOT NULL DEFAULT 40,
    "driverId" UUID,
    "attendantId" UUID,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "insuranceExpiry" TIMESTAMP(3),
    "fitnessExpiry" TIMESTAMP(3),
    "registrationExpiry" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transport_vehicles_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "transport_vehicle_documents" (
    "id" UUID NOT NULL,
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
-- CreateTable
CREATE TABLE "transport_drivers" (
    "id" UUID NOT NULL,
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
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transport_drivers_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "transport_attendants" (
    "id" UUID NOT NULL,
    "institutionId" TEXT NOT NULL,
    "staffId" UUID,
    "employeeId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "badgeNumber" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transport_attendants_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "transport_routes" (
    "id" UUID NOT NULL,
    "institutionId" TEXT NOT NULL,
    "routeNumber" TEXT NOT NULL,
    "routeName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transport_routes_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "transport_stops" (
    "id" UUID NOT NULL,
    "routeId" UUID NOT NULL,
    "stopNumber" INTEGER NOT NULL,
    "stopName" TEXT NOT NULL,
    "pickupTime" TEXT,
    "dropTime" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transport_stops_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "transport_schedules" (
    "id" UUID NOT NULL,
    "institutionId" TEXT NOT NULL,
    "routeId" UUID NOT NULL,
    "vehicleId" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "attendantId" UUID,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transport_schedules_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "transport_vehicles_institutionId_vehicleNumber_key" ON "transport_vehicles"("institutionId", "vehicleNumber");
CREATE INDEX "transport_vehicles_institutionId_idx" ON "transport_vehicles"("institutionId");
CREATE INDEX "transport_vehicles_institutionId_status_idx" ON "transport_vehicles"("institutionId", "status");
CREATE INDEX "transport_vehicles_driverId_idx" ON "transport_vehicles"("driverId");
CREATE INDEX "transport_vehicles_attendantId_idx" ON "transport_vehicles"("attendantId");
-- CreateIndex
CREATE INDEX "transport_vehicle_documents_vehicleId_idx" ON "transport_vehicle_documents"("vehicleId");
CREATE INDEX "transport_vehicle_documents_documentType_idx" ON "transport_vehicle_documents"("documentType");
-- CreateIndex
CREATE UNIQUE INDEX "transport_drivers_institutionId_employeeId_key" ON "transport_drivers"("institutionId", "employeeId");
CREATE UNIQUE INDEX "transport_drivers_institutionId_licenseNumber_key" ON "transport_drivers"("institutionId", "licenseNumber");
CREATE INDEX "transport_drivers_institutionId_idx" ON "transport_drivers"("institutionId");
CREATE INDEX "transport_drivers_institutionId_status_idx" ON "transport_drivers"("institutionId", "status");
-- CreateIndex
CREATE UNIQUE INDEX "transport_attendants_institutionId_employeeId_key" ON "transport_attendants"("institutionId", "employeeId");
CREATE INDEX "transport_attendants_institutionId_idx" ON "transport_attendants"("institutionId");
CREATE INDEX "transport_attendants_institutionId_status_idx" ON "transport_attendants"("institutionId", "status");
-- CreateIndex
CREATE UNIQUE INDEX "transport_routes_institutionId_routeNumber_key" ON "transport_routes"("institutionId", "routeNumber");
CREATE INDEX "transport_routes_institutionId_idx" ON "transport_routes"("institutionId");
CREATE INDEX "transport_routes_institutionId_status_idx" ON "transport_routes"("institutionId", "status");
-- CreateIndex
CREATE INDEX "transport_stops_routeId_idx" ON "transport_stops"("routeId");
CREATE INDEX "transport_stops_routeId_stopNumber_idx" ON "transport_stops"("routeId", "stopNumber");
-- CreateIndex
CREATE INDEX "transport_schedules_institutionId_idx" ON "transport_schedules"("institutionId");
CREATE INDEX "transport_schedules_institutionId_status_idx" ON "transport_schedules"("institutionId", "status");
CREATE INDEX "transport_schedules_vehicleId_idx" ON "transport_schedules"("vehicleId");
CREATE INDEX "transport_schedules_driverId_idx" ON "transport_schedules"("driverId");
CREATE INDEX "transport_schedules_routeId_idx" ON "transport_schedules"("routeId");
-- AddForeignKey
ALTER TABLE "transport_vehicles" ADD CONSTRAINT "transport_vehicles_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "transport_vehicles" ADD CONSTRAINT "transport_vehicles_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "transport_drivers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "transport_vehicles" ADD CONSTRAINT "transport_vehicles_attendantId_fkey" FOREIGN KEY ("attendantId") REFERENCES "transport_attendants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "transport_vehicle_documents" ADD CONSTRAINT "transport_vehicle_documents_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "transport_vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "transport_drivers" ADD CONSTRAINT "transport_drivers_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "transport_drivers" ADD CONSTRAINT "transport_drivers_staffId_institutionId_fkey" FOREIGN KEY ("staffId", "institutionId") REFERENCES "staff"("id", "institutionId") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "transport_attendants" ADD CONSTRAINT "transport_attendants_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "transport_attendants" ADD CONSTRAINT "transport_attendants_staffId_institutionId_fkey" FOREIGN KEY ("staffId", "institutionId") REFERENCES "staff"("id", "institutionId") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "transport_routes" ADD CONSTRAINT "transport_routes_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "transport_stops" ADD CONSTRAINT "transport_stops_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "transport_routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "transport_schedules" ADD CONSTRAINT "transport_schedules_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "transport_schedules" ADD CONSTRAINT "transport_schedules_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "transport_routes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "transport_schedules" ADD CONSTRAINT "transport_schedules_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "transport_vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "transport_schedules" ADD CONSTRAINT "transport_schedules_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "transport_drivers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "transport_schedules" ADD CONSTRAINT "transport_schedules_attendantId_fkey" FOREIGN KEY ("attendantId") REFERENCES "transport_attendants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AlterTable
ALTER TABLE "transport_allocations" ADD COLUMN "startDate" TIMESTAMP(3);
ALTER TABLE "transport_allocations" ADD COLUMN "endDate" TIMESTAMP(3);
ALTER TABLE "transport_allocations" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE "transport_allocations" ADD COLUMN "changeRequestReason" TEXT;
ALTER TABLE "transport_allocations" ADD COLUMN "changeRequestedAt" TIMESTAMP(3);
ALTER TABLE "transport_allocations" ADD COLUMN "changeApprovedBy" TEXT;
ALTER TABLE "transport_allocations" ADD COLUMN "changeApprovedAt" TIMESTAMP(3);
-- CreateIndex
CREATE INDEX "transport_allocations_institutionId_status_idx" ON "transport_allocations"("institutionId", "status");
