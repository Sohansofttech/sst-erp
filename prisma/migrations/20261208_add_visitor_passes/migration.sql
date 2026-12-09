-- CreateTable
CREATE TABLE "visitor_passes" (
    "id" UUID NOT NULL,
    "institutionId" TEXT NOT NULL,
    "passNumber" TEXT NOT NULL,
    "visitorName" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "idProofType" TEXT,
    "idProofNumber" TEXT,
    "organization" TEXT,
    "purpose" TEXT NOT NULL,
    "hostName" TEXT NOT NULL,
    "hostDepartment" TEXT,
    "gateName" TEXT,
    "vehicleNumber" TEXT,
    "checkInTime" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkOutTime" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'CHECKED_IN',
    "issuedBy" TEXT,
    "checkedOutBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visitor_passes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "visitor_passes_institutionId_status_idx" ON "visitor_passes"("institutionId", "status");

-- CreateIndex
CREATE INDEX "visitor_passes_institutionId_checkInTime_idx" ON "visitor_passes"("institutionId", "checkInTime");

-- CreateIndex
CREATE UNIQUE INDEX "visitor_passes_institutionId_passNumber_key" ON "visitor_passes"("institutionId", "passNumber");

-- AddForeignKey
ALTER TABLE "visitor_passes" ADD CONSTRAINT "visitor_passes_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visitor_passes" ADD CONSTRAINT "visitor_passes_issuedBy_fkey" FOREIGN KEY ("issuedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "visitor_passes" ADD CONSTRAINT "visitor_passes_checkedOutBy_fkey" FOREIGN KEY ("checkedOutBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
