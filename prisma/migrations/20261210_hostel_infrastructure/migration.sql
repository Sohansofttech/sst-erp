-- CreateTable
CREATE TABLE "hostel_blocks" (
    "id" UUID NOT NULL,
    "institutionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "wardenUserId" TEXT,
    "address" TEXT,
    "phone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hostel_blocks_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "hostel_rooms" (
    "id" UUID NOT NULL,
    "institutionId" TEXT NOT NULL,
    "blockId" TEXT NOT NULL,
    "roomNumber" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "floor" INTEGER,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hostel_rooms_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "hostel_beds" (
    "id" UUID NOT NULL,
    "institutionId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "bedNumber" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'VACANT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hostel_beds_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "hostel_allocations" (
    "id" UUID NOT NULL,
    "institutionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "bedId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "allocatedDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vacatedDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "hostel_allocations_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "hostel_leave_requests" (
    "id" UUID NOT NULL,
    "institutionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "approvalRequestId" TEXT NOT NULL,
    "leaveType" TEXT NOT NULL,
    "departureDate" TIMESTAMP(3) NOT NULL,
    "returnDate" TIMESTAMP(3) NOT NULL,
    "destination" TEXT,
    "purpose" TEXT NOT NULL,
    "emergencyContact" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "actualDeparture" TIMESTAMP(3),
    "actualReturn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hostel_leave_requests_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "hostel_maintenance_tickets" (
    "id" UUID NOT NULL,
    "institutionId" TEXT NOT NULL,
    "blockId" TEXT,
    "roomId" TEXT,
    "bedId" TEXT,
    "reportedById" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "assignedToId" TEXT,
    "estimatedCost" DOUBLE PRECISION,
    "actualCost" DOUBLE PRECISION,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hostel_maintenance_tickets_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "hostel_attendance" (
    "id" UUID NOT NULL,
    "institutionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" TEXT NOT NULL,
    "markedById" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hostel_attendance_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "hostel_blocks_institutionId_idx" ON "hostel_blocks"("institutionId");
-- CreateIndex
CREATE UNIQUE INDEX "hostel_blocks_institutionId_name_key" ON "hostel_blocks"("institutionId", "name");
-- CreateIndex
CREATE INDEX "hostel_rooms_institutionId_idx" ON "hostel_rooms"("institutionId");
-- CreateIndex
CREATE INDEX "hostel_rooms_blockId_idx" ON "hostel_rooms"("blockId");
-- CreateIndex
CREATE UNIQUE INDEX "hostel_rooms_blockId_roomNumber_key" ON "hostel_rooms"("blockId", "roomNumber");
-- CreateIndex
CREATE INDEX "hostel_beds_institutionId_idx" ON "hostel_beds"("institutionId");
-- CreateIndex
CREATE INDEX "hostel_beds_roomId_idx" ON "hostel_beds"("roomId");
-- CreateIndex
CREATE UNIQUE INDEX "hostel_beds_roomId_bedNumber_key" ON "hostel_beds"("roomId", "bedNumber");
-- CreateIndex
CREATE UNIQUE INDEX "hostel_allocations_studentId_key" ON "hostel_allocations"("studentId");
-- CreateIndex
CREATE UNIQUE INDEX "hostel_allocations_bedId_key" ON "hostel_allocations"("bedId");
-- CreateIndex
CREATE INDEX "hostel_allocations_institutionId_idx" ON "hostel_allocations"("institutionId");
-- CreateIndex
CREATE INDEX "hostel_allocations_institutionId_status_idx" ON "hostel_allocations"("institutionId", "status");
-- CreateIndex
CREATE UNIQUE INDEX "hostel_leave_requests_approvalRequestId_key" ON "hostel_leave_requests"("approvalRequestId");
-- CreateIndex
CREATE INDEX "hostel_leave_requests_institutionId_studentId_status_idx" ON "hostel_leave_requests"("institutionId", "studentId", "status");
-- CreateIndex
CREATE INDEX "hostel_leave_requests_institutionId_departureDate_idx" ON "hostel_leave_requests"("institutionId", "departureDate");
-- CreateIndex
CREATE INDEX "hostel_leave_requests_approvalRequestId_idx" ON "hostel_leave_requests"("approvalRequestId");
-- CreateIndex
CREATE INDEX "hostel_maintenance_tickets_institutionId_status_idx" ON "hostel_maintenance_tickets"("institutionId", "status");
-- CreateIndex
CREATE INDEX "hostel_maintenance_tickets_institutionId_blockId_idx" ON "hostel_maintenance_tickets"("institutionId", "blockId");
-- CreateIndex
CREATE INDEX "hostel_maintenance_tickets_reportedById_idx" ON "hostel_maintenance_tickets"("reportedById");
-- CreateIndex
CREATE INDEX "hostel_maintenance_tickets_assignedToId_idx" ON "hostel_maintenance_tickets"("assignedToId");
-- CreateIndex
CREATE INDEX "hostel_attendance_institutionId_date_idx" ON "hostel_attendance"("institutionId", "date");
-- CreateIndex
CREATE INDEX "hostel_attendance_institutionId_studentId_idx" ON "hostel_attendance"("institutionId", "studentId");
-- CreateIndex
CREATE UNIQUE INDEX "hostel_attendance_institutionId_studentId_date_key" ON "hostel_attendance"("institutionId", "studentId", "date");
-- AddForeignKey
ALTER TABLE "hostel_blocks" ADD CONSTRAINT "hostel_blocks_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_blocks" ADD CONSTRAINT "hostel_blocks_wardenUserId_fkey" FOREIGN KEY ("wardenUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_rooms" ADD CONSTRAINT "hostel_rooms_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_rooms" ADD CONSTRAINT "hostel_rooms_blockId_fkey" FOREIGN KEY ("blockId") REFERENCES "hostel_blocks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_beds" ADD CONSTRAINT "hostel_beds_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_beds" ADD CONSTRAINT "hostel_beds_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "hostel_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_allocations" ADD CONSTRAINT "hostel_allocations_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_allocations" ADD CONSTRAINT "hostel_allocations_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_allocations" ADD CONSTRAINT "hostel_allocations_bedId_fkey" FOREIGN KEY ("bedId") REFERENCES "hostel_beds"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_allocations" ADD CONSTRAINT "hostel_allocations_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "hostel_rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_leave_requests" ADD CONSTRAINT "hostel_leave_requests_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_leave_requests" ADD CONSTRAINT "hostel_leave_requests_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_leave_requests" ADD CONSTRAINT "hostel_leave_requests_approvalRequestId_fkey" FOREIGN KEY ("approvalRequestId") REFERENCES "approval_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_maintenance_tickets" ADD CONSTRAINT "hostel_maintenance_tickets_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_maintenance_tickets" ADD CONSTRAINT "hostel_maintenance_tickets_blockId_fkey" FOREIGN KEY ("blockId") REFERENCES "hostel_blocks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_maintenance_tickets" ADD CONSTRAINT "hostel_maintenance_tickets_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "hostel_rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_maintenance_tickets" ADD CONSTRAINT "hostel_maintenance_tickets_bedId_fkey" FOREIGN KEY ("bedId") REFERENCES "hostel_beds"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_maintenance_tickets" ADD CONSTRAINT "hostel_maintenance_tickets_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_maintenance_tickets" ADD CONSTRAINT "hostel_maintenance_tickets_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_attendance" ADD CONSTRAINT "hostel_attendance_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_attendance" ADD CONSTRAINT "hostel_attendance_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hostel_attendance" ADD CONSTRAINT "hostel_attendance_markedById_fkey" FOREIGN KEY ("markedById") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
